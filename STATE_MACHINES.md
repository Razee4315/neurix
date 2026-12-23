# State machines

Every flow in Neurix that moves through states is listed here: where it
lives, its states, what moves it, and what it guarantees. Read this before
changing any of them. The rules for adding a new one are in
[AGENTS.md](AGENTS.md#state-logic).

**Conventions.** States are a tagged union with a `kind` field (Rust: an
`enum`). Events are actions named in `SCREAMING_SNAKE_CASE`. Each reducer
is a pure function in its own `.ts` file, with a `.test.ts` beside it. A
reducer returns the *same object* when an action does not apply, so
callers can tell "ignored" from "changed" and React skips the re-render.
Anything asynchronous carries an id (`attempt`, `runId`, `ticket`), and
results tagged with an id that is no longer current are dropped.

| ID | Machine | Pure logic | Driven by | Tests |
|----|---------|------------|-----------|-------|
| M1 | Model in memory (backend) | `src-tauri/src/model_slot.rs` | `commands/model_cmds.rs`, `commands/chat_cmds.rs` | `model_slot.rs` (`#[cfg(test)]`) |
| M1 | Model status (front end) | `src/context/modelMachine.ts` | `src/context/AppContext.tsx` | `modelMachine.test.ts` |
| M2 | Model download | `src/context/downloadMachine.ts` | `src/context/DownloadContext.tsx` | `downloadMachine.test.ts` |
| M3 | Chat turn + message queue | `src/pages/chat/turn.ts` | `src/pages/ChatPage.tsx` | `turn.test.ts` |
| M4 | Test reply ("Try it" / "Say hi") | `src/utils/useTestRun.ts` | `CharacterEditPage.tsx`, `FriendEditPage.tsx` | `useTestRun.test.ts` |
| M5 | Download hand-off | `src/utils/downloadHandoff.ts` | `src/pages/DownloadingPage.tsx` | `downloadHandoff.test.ts` |
| M7 | Confirm dialog | `src/components/ui/dialogState.ts` | `src/components/ui/ConfirmDialog.tsx` | `dialogState.test.ts` |
| M8 | Sidebar recent chats | `src/components/layout/recents.ts` | `src/components/layout/Sidebar.tsx` | `recents.test.ts` |

(M6 was folded into M3: the connector fetches' timeouts.)

---

## M1: Model in memory

One model at a time is held in memory. The backend owns the truth; the
front end mirrors it, and adds the one state the backend does not keep:
*loading*.

### Backend: `ModelSlot<M>` and `ModelOps`

```mermaid
stateDiagram-v2
  [*] --> Empty
  Empty --> Ready: set_ready (load finished)
  Ready --> Ready: set_ready (switch; old model returned to be freed)
  Ready --> InUse: checkout(ticket), reply starts
  InUse --> Ready: checkin(same ticket)
  InUse --> InUse: checkin(other ticket), stale copy dropped
  InUse --> Empty: lost(ticket), reply task panicked
  Ready --> Empty: clear (unload / delete / before a load)
  InUse --> Releasing: clear (cancels the reply)
  Releasing --> Empty: checkin(same ticket), weights freed
  Releasing --> Empty: lost(same ticket)
  Releasing --> Ready: set_ready (load gave up waiting)
```

- **`ModelOps`** (`state.rs`) is a fair `tokio::sync::Mutex<()>`, held across
  `load_model`, `unload_model` and `delete_model`. The slot is `Empty` while a
  load reads its file. **Lock order: `ModelOps`, then `SharedState`.**
- `Releasing { ticket }`: unloaded while a reply had the model out. Nothing
  is active and `checkout` says `NoModel`, but the weights are still in
  memory until the cancelled reply returns them. `load_model` and
  `delete_model` call `state::wait_for_release` after `clear`, which waits on
  `MODEL_RETURNED` (woken by `return_model` / `model_lost`) and gives up
  after 30 s. `return_model` frees a stale copy under the state lock, so a
  waiter never sees `Empty` while those weights are still held.
- Guarantees: two models are never in memory at once; the model asked for
  last is the one that ends up loaded; an unload during a load is not undone
  by the load finishing; a file is never deleted mid-load; a reply that
  outlived an unload and reload cannot put its stale copy back.
- `checkout` returns `Busy` ("…still busy…") while a reply holds the model;
  `chatService.runInference` retries on that text. Keep the wording.

### Front end: `ModelStatus`

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> loading: LOAD_STARTED(id, ticket)
  ready --> loading: LOAD_STARTED(id, ticket)
  loading --> loading: LOAD_STARTED (newer ticket, latest wins)
  loading --> ready: LOAD_ENDED(latest ticket, model)
  loading --> idle: LOAD_ENDED(latest ticket, null)
  loading --> idle: LOAD_ABANDONED(latest ticket), 90 s timeout
  idle --> ready: LOAD_ENDED after abandon (a late load is adopted)
  idle --> ready: SYNCED(model)
  ready --> idle: SYNCED(null)
```

- `useAppContext().modelStatus` / `loadingModelId` is **the** answer to "is
  a model loading?" anywhere in the app. Never keep a local loading flag for
  a model load.
- `loadModel(id)`: a second call for the model already loading shares that
  promise; a call for another model queues behind it in the backend.
  `activeModel*` fields are `null` while loading (the old model is already
  gone in the backend).

## M2: Model download

```mermaid
stateDiagram-v2
  [*] --> checking: START
  checking --> downloading: CHECKS_PASSED
  checking --> failed: CHECK_FAILED (offline, no space, no settings)
  checking --> paused: CHECK_BLOCKED_BY_WIFI (reason wifi-blocked)
  checking --> paused: PAUSE (reason user, checks abandoned)
  downloading --> verifying: NATIVE Verifying
  downloading --> pausing: PAUSE / WIFI_LOST
  verifying --> pausing: PAUSE / WIFI_LOST
  pausing --> paused: NATIVE Cancelled (reason user / wifi-lost)
  pausing --> checking: NATIVE Cancelled with resume queued
  downloading --> failed: NATIVE Failed / REJECTED
  verifying --> finished: NATIVE Finished
  verifying --> failed: NATIVE Failed
  downloading --> paused: NATIVE Failed / REJECTED after APP_HIDDEN (reason away)
  paused --> checking: START (resume) / WIFI_BACK (wifi-lost, wifi-blocked) / APP_VISIBLE (away)
  failed --> checking: START (retry)
  checking --> [*]: CANCEL
  downloading --> [*]: CANCEL
  paused --> [*]: CANCEL / REMOVE
  failed --> [*]: CANCEL / REMOVE
  finished --> [*]: REMOVE
```

- `START` or `WIFI_BACK` during `pausing` sets `resume`: the download
  restarts once the transfer has stopped, instead of the request being lost.
- `WIFI_BACK` is sent when WiFi returns or the WiFi-only rule is turned off.
  It restarts a download paused for lost WiFi and one the rule blocked
  before it began; the pages also offer a plain Resume next to "Use this
  connection".
- `pausing` records `from` (`downloading` or `verifying`). A `Failed` event
  while pausing for lost WiFi becomes a WiFi-lost pause only when it broke
  the transfer; a failure while verifying is a real failure. A file that
  failed verification is deleted, so its bytes reset to 0, as do a new
  download's after a finished one.
- A pause sent before the backend registered the transfer is lost there:
  on `Started` or `Progress` while `pausing`, the provider sends it again,
  once per attempt. The provider re-checks WiFi right before the native
  call, so WiFi dropping during the checks pauses instead of failing.
- On a phone, `APP_HIDDEN` marks a running transfer (`wasAway`): Android soon
  stops an app it cannot see. If that transfer then breaks, it is paused with
  reason `away` and starts again on `APP_VISIBLE`, which the provider also
  sends when the break is only reported once the app is back. The new attempt
  is not marked, so a transfer that breaks again is a real failure.
- `attempt` numbers are unique across the session. The pre-flight checks and
  every native event carry theirs, so a cancelled or superseded attempt can
  never move a newer one. A native download that starts after its entry was
  cancelled is discarded by the provider.
- The provider launches checks for every entry that enters `checking`
  (`toLaunch`), so the machine alone decides when a download (re)starts.
- Pages read the derived `DownloadState` (`status`, `error`, `blockedByWifi`);
  `checking` and `pausing` read as `"downloading"`.
- Backend counterpart: `active_downloads` + `discard_on_cancel` in `state.rs`
  (a cancelled transfer's file is deleted only after its loop has exited).

## M3: Chat turn and message queue

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> preparing: PREPARE(request), no model loaded
  preparing --> load_failed: PREPARE_FAILED(problem)
  preparing --> idle: CANCEL_PREPARE
  load_failed --> preparing: PREPARE (Try again repeats the request)
  load_failed --> idle: DISMISS (a queued send goes back to the queue, held)
  idle --> gathering: RUN_STARTED(runId)
  preparing --> gathering: RUN_STARTED(runId)
  gathering --> starting: INFERENCE_STARTED
  gathering --> idle: STOP (the model is never asked; the chat is restored)
  starting --> reading: PROMPT_PROGRESS
  starting --> streaming: TOKEN
  reading --> streaming: TOKEN
  starting --> stopping: STOP
  reading --> stopping: STOP
  streaming --> stopping: STOP
  streaming --> idle: RUN_ENDED
  stopping --> idle: RUN_ENDED
  reading --> idle: RUN_ENDED (error)
  starting --> idle: RUN_ENDED (error)
```

- `TurnRequest` (`send` with its text, or `redo` with `extend`) is kept in
  `preparing` / `load-failed`, so **Try again repeats exactly what was asked**.
- Queue: `QUEUE_ADD`, `QUEUE_REMOVE`, `QUEUE_RESUME`. `paused` holds the
  reason the queue waits (`PAUSED.*`). It is set by STOP or a failed run
  only while something is queued, cleared by `RUN_STARTED` and when the
  queue empties. `nextQueued(state, modelLoading)` says what to send now.
- `isGenerating(turn)` means a reply is under way and Stop applies;
  `isBusy(turn)` means a new turn must wait or queue.
- Stop while sources are read (`gathering`): `handleStop` puts the chat back
  at once (the run's `restore`). The run, when its sources arrive, sees it is
  no longer current and touches nothing, since a newer turn may be under way.
- Stop before the backend starts the reply: `chatService.runInference` takes
  an `AbortSignal` that ends its busy-retry wait, and ChatPage re-sends the
  stop on the reply's first event if the turn is already `stopping`.
- The token stream itself (text, reasoning) is display state buffered per
  animation frame in `streamRef`. It is not part of the machine, on purpose.
- Connector fetches have timeouts (`connector_cmds.rs`: 15 s connect, 45 s
  request; IMAP 30 s socket), so `gathering` always ends.

## M4: Test reply

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> running: START(runId)
  done --> running: START(runId)
  failed --> running: START(runId)
  running --> stopping: STOP
  stopping --> running: START(new runId)
  running --> done: COMPLETE(runId)
  stopping --> done: COMPLETE(runId)
  running --> failed: FAILED(runId)
  running --> idle: RESET (stops the run)
```

`useTestRun()` exposes `running`, `text`, `error`, `start`, `stop`, `reset`.
Events from any run but the current one are dropped. The side effects live
in `createTestRunner` (same file, tested with a fake model): each run has an
`AbortSignal`, so Stop also ends a wait for a busy model, and a reply that
only started after its Stop (the stop found nothing to stop) is stopped again
on its first event. The run is stopped if the page closes, whether it was
running or already stopping.

## M5: Download hand-off

```mermaid
stateDiagram-v2
  [*] --> waiting
  waiting --> scheduled: download finished
  scheduled --> models: after 1.2 s, a model is already loaded
  scheduled --> opening: after 1.2 s, first install
  opening --> chat: model loaded
  opening --> models: load failed
  scheduled --> cancelled: page closed
  opening --> cancelled: page closed (no navigation)
```

## M7: Confirm dialog

```mermaid
stateDiagram-v2
  [*] --> closed
  closed --> open: showConfirm / showAlert
  open --> open: another question (the previous one is settled as cancel)
  open --> closed: confirm / cancel / Escape
```

Every `showConfirm` promise settles.

## M8: Sidebar recent chats

```mermaid
stateDiagram-v2
  [*] --> pending: CHAT_STARTED
  pending --> saved: first save shows up in the list (HISTORY_CHANGED)
  pending --> dropped: CHAT_SAVE_FAILED
```

---

## Reviewed and left as they are

These hold state but are simple and correct; they need no machine.

| Where | Why it is fine |
|-------|----------------|
| `SettingsPage.tsx` optimistic `pending` map | Snaps back on a failed save. |
| `AppContext.tsx` `settings` + `settingsFailed` | Keeping the last good settings after a failed refresh is intended. |
| `MyModelsPage`, `ModelStorePage`, `ChatHistoryPage` fetch status | Already `"loading" \| "ready" \| "error"`; history guards with a request id. |
| `AddModelPage.tsx` | Already a tagged `status` union. |
| `utils/connectors.ts` Gmail `signedIn` | Mirrors the in-memory password; both are always set together. |
| Android screen-on (`androidBridge.ts`, `ScreenBridge.kt`) | Derived from "is anything transferring"; ends when the app is left. |
| `ChatPage.tsx` conversation opening, `SplashScreen.tsx` boot routing | One-shot effects with guards. |
