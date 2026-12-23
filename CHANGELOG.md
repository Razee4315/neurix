# Changelog

All notable changes to Neurix. Finding IDs (F-, M-, D-, C-, O-) refer to
[AUDIT_PROGRESS.md](AUDIT_PROGRESS.md).

## v1.3.0

A calmer, plainer interface: fewer words, fewer boxes, no jargon on the way in.

### Interface
- The logo shows the moment the window opens, instead of an empty window until the app has loaded
- First run is two short steps: one sentence and a button, then one model to download, chosen for the device
- The download page shows one number, one bar and the time left; file details are folded away
- New sidebar: New chat, Search, Models and Connectors above the chats, with the model in use at the foot. Phones have four tabs instead of five
- Models and Model Store are one place with two tabs. An installed model is one row; speed test, stop and delete are in its menu
- Chats: pin, rename, folders, export and delete move into one menu per chat
- Settings open one topic at a time: a menu beside it on a computer, a list on a phone
- Themes are chosen from live previews, each a small window of the app drawn in that theme; text size is a slider
- Connectors are one plain list; the character editor asks for less and shows counts only near the limit
- With no model installed, a new chat offers one instead of prompts it could not answer
- Plain words: "Offline mode" for Air-Gap, "Neurix" for the default character; precision codes appear only in details
- The memory counter in the message box appears once the chat is half full

### Android
- No background service and no notifications, so the app asks for fewer permissions
- A smaller download: fonts are packed once instead of three times
- The screen stays on while a model downloads. If you leave the app, the download carries on when you come back

### Fixes
- The mountain paintings, which stayed dark in the light theme, are gone

### Dependencies
- Security updates for serde_json, and for Vite on the website

## v1.2.0

Graphite is back, replies can run much longer, and a round of fixes found
by a full audit of the engine, the chat and the interface.

### Interface
- Graphite (warm graphite, clay accent) is the default and first theme again, and the dark half of Match system; Karakoram is retired and moves to Graphite
- The clay app icon and logo are back, the artwork trades its teal for clay, Paper returns to rust ink and Deodar to juniper-berry blue, so nothing uses green
- Inter and JetBrains Mono now ship complete (the bundled files held a single letter), and Text size reaches every label
- Pages with scripts open in your browser from the preview, where they run in full
- Thin scrollbars on desktop, a command palette that keeps focus, mermaid diagrams in the theme's own flat colours, readable destructive buttons, no splash glow

### Chat
- Max Reply Length in Settings (up to 8,192 tokens); the engine gives each reply the room left in the context window, and thinking models keep their thinking budget
- Continue no longer glues the first word onto the reply
- Renamed chats keep their names; Edit no longer drops later messages until you send; stopping while sources load no longer corrupts the chat
- Code fences, inline math, emphasis and `$$...$$` render correctly; Find handles every language; streaming no longer re-renders the whole chat per token

### Engine and data
- Deleting a chat or turning history off clears the cached prompt; clear-all also deletes the folder index
- Replies finish sooner: the prompt cache is written after the reply completes, and only when it grew
- Loading or deleting a model waits for a stopped reply to release the old one
- A malformed model header from Hugging Face is refused instead of crashing the app
- Downloads paused for WiFi resume on their own; failed downloads say so clearly

### Security
- Dependency updates for new advisories: `url` 2.5.9, `cookie` 0.18.3 and `quinn-udp` 0.5.16 in the app, `ws` 8.23.1 in the website

## v0.6.0

A new look on every screen, and connectors: the assistant can read your own
sources, on the device and read only.

### Interface
- Graphite, a warm graphite theme with a clay accent, is the new default (it replaces Obsidian; the old choice carries over)
- New Neurix logo and app icon on Windows, macOS, iOS and Android, including a proper Android adaptive and themed icon
- Desktop: a sidebar with recent chats, search and an account menu, the model picker next to Send, and Cmd/Ctrl+, for Settings
- Phones: the greeting, chips and controls are sized for touch, the source chips under the message box scroll with a fade, and the status and navigation bars follow the theme (dark icons on Paper)
- Settings that only mean something with a keyboard or a wide window (Send with Enter, Chat width) are hidden on phones

### Friends
- Create a friend in a few taps: start from one of eight people (best friend, mentor, coach, study buddy, roommate, storyteller, listener, language partner), then change anything
- Choose who they are to you, up to five personality traits, how casual, funny and long-winded they are, and whether they use emojis
- Optional backstory, speech habits, a first message, and things they remember about you, which stay on the device and are left out when a friend is shared
- A live card shows the friend as you build it, and "Say hi" tries them on the loaded model before you save
- A friend's chat opens with their face, name and greeting, and suggestions that fit the relationship

### Connectors
- GitHub: public repositories, their README and open issues and pull requests (desktop and Android)
- Gmail: the newest emails, read only, with an app password that is kept in memory only (desktop and Android)
- Local folders: text files in folders you pick (desktop)
- Documents: text, Markdown, CSV and JSON files you pick on a phone, copied into the app (Android)
- The material that best matches your question goes next to it, and each source can be switched off per chat from a chip under the message box

### Fixes
- The Android build no longer defines the launcher background color twice
- Labels on clay buttons meet WCAG AA contrast

## v0.5.0

The inference engine was replaced. Answers are better and arrive sooner,
and the model list is current.

### Engine
- Inference runs on llama.cpp instead of Candle
- The model stays loaded between messages and keeps the conversation in memory: a follow-up no longer re-reads the whole chat, and weights are no longer re-read from disk for every message
- Prompts use the chat template stored in each model file. This fixes a doubled start token on Llama models, the wrong end-of-turn token on Qwen, SmolLM2 and Phi, and a fake extra turn on Gemma
- Replies are no longer cut off by tables, code or lists that repeat short patterns, or by lines that begin with "User:"
- Reasoning models are supported: thinking is shown apart from the answer, and can be switched on per message where the model allows it
- Thread count follows the device's fast cores and context size follows its memory; both can be set by hand
- A built-in speed test reports tokens per second on this device

### Models
- New catalog: Qwen 3.5 (0.8B, 2B, 4B), LFM 2.5 (1.2B, 2.6B) and Gemma 4 (E2B, E4B)
- Every download is verified against a pinned SHA-256
- The separate tokenizer download is gone; a model is one file
- Earlier models stay usable if already installed

### Interface
- The store suggests a model for this device and downloads it in one tap; models show relative quality and speed and what memory they need
- First run is a single screen
- Downloads continue in the background on Android, and a WiFi-only block can be overridden where it appears
- Four themes replace the previous ten. Each sets its own typeface, corner shapes, backdrop, surface texture, glow and icon weight: Obsidian, Paper, Phosphor and Dusk. A theme chosen in an earlier version maps to the closest of the four
- The theme picker is one compact row of live swatches
- New icon set (Phosphor), drawn in the weight the active theme chooses
- Settings: new Performance section

### Requirements
- Android 9 or later (was Android 7)

### Not yet verified on a device
- The Android background-download service and on-device speed were built and tested in CI, not on a physical phone

## v0.4.1 and v0.4.2

No app changes. These releases repair the Android build in the release
pipeline; v0.4.0 and v0.4.1 were published with Windows installers only.

- Android SDK setup no longer requests the removed `tools` package (v0.4.1)
- The two Tauri CLI copies used by the Android build are pinned to the same version (v0.4.2)

## v0.4.0

A full pass over the app from a UX and code audit: chat reliability, honest
download states, keyboard access, a theme system and a visual refresh.

### Features
- Ten color themes, dark and light, with live previews, plus four text sizes [D-01, M-11]
- SVG icon set and illustrations for the splash screen, chat and empty states [D-02, D-03]
- Switch the loaded model from the chat header [M-07]
- Continue a reply that hit the length limit; the app says why a reply stopped early [F-13, M-03]
- Undo for deleted messages and conversations [M-05]
- Unsent messages are kept as a draft [M-04]
- History search covers message text, with snippets [F-24, M-06]
- Export and import a backup of chats and custom characters [M-09]
- Unload a model to free memory [M-10]
- Warning before downloading a model that is too large for the device's memory [M-01]
- A first install loads the model and opens chat directly [F-42]
- The walkthrough is shown once [M-12]

### Fixes
- Chats are saved as one conversation, every time [F-01]
- The loaded model is recognised after launch; no duplicate loads [F-03]
- Deleting a message or an error no longer makes the model forget earlier context [F-04]
- Leaving mid-reply keeps the partial reply in the same chat and respects "Save chat history" [F-05]
- A failed model load stays on the chat screen with Retry and keeps your message [F-08]
- If generation fails, the model is no longer lost from memory [F-09]
- Replies containing "user:" (YAML, code, prose) are no longer cut off [F-10]
- Starting a new chat mid-reply no longer leaks the old reply into it [F-11]
- You can type the next message while a reply is generating; Enter adds a line on touch keyboards [F-12]
- Copy and share report what actually happened [F-15]
- Settings changes no longer overwrite each other; the last-used model is remembered [F-21]
- Opening an old chat restores the character it was held with [F-26]
- Windows: WiFi-only no longer blocks downloads; on phones, a paused download says why [F-29]
- A failed tokenizer download is reported as a failure and retries without re-downloading the model [F-30]
- Deleting the model in use unloads it [F-31]
- Cancelling a download deletes the partial file; pausing keeps it [F-33]
- Downloads handle already-complete partial files, stall after 45 s without data, and show current speed [F-34]
- Interrupted downloads reappear as paused after a restart [F-35]
- Settings toggles roll back and explain if saving fails [F-37]
- Corrupt settings are backed up and replaced with defaults instead of breaking the app [F-43]
- Character editor: Cancel, unsaved-changes prompt, one set of limits shared with import [F-40, F-41]

### Accessibility
- Message actions reachable by mouse hover and keyboard, not only long-press [F-06]
- History rows, settings rows and character cards are real buttons; no nested buttons [F-27, F-38]
- Dialogs and sheets keep focus inside and return it on close; destructive prompts focus Cancel [F-27]
- Back button on sub-pages; the tab bar highlights where you are [F-28, M-08]
- Toasts are announced to screen readers [F-45]
- Respects "reduce motion" [F-18]
- Every theme meets WCAG AA contrast for body text (checked by a unit test)

### Performance
- App bundle 4.33 MB → 0.50 MB by replacing the icon font with SVG icons [O-03]
- The previous model is freed before a new one loads, and before each reload [F-02, O-04]
- No backend polling during downloads [F-36]
- Streaming text renders once per frame; scrolling up while streaming stays put [F-07, O-06]
- History listing skips message bodies [O-07]

### Security
- Model ids are validated before touching the filesystem [F-39]
- Downloads are checked against the SHA-256 HuggingFace reports, when it reports one [M-02]

### Cleanup
- Removed unused plugins (http, shell), crates (uuid, anyhow, candle-nn), npm packages and permissions [C-01, C-02]
- Removed unused components, dev proxy config, husky / lint-staged and the stale plan [C-03, C-04]
- CI now runs lint, unit tests, `cargo test` and clippy [C-07]
- Release builds log at Info level [C-08]

### Upgrade notes
- No new environment variables; `VITE_API_BASE_URL` and `VITE_APP_NAME` were removed (unused).
- No data migration. Settings gain `theme` and `onboarding_done`; existing settings and chats load unchanged.
- `npm test` now runs once; use `npm run test:watch` to watch.

### Known limitations
- A reply still reloads the model weights from disk first (F-02).
- Downloads on Android continue only while the app stays open (F-32).
- Gemma 2 2B loading has not been re-tested (F-47).
