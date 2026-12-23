import { CharacterPicker } from "@/components/character/CharacterPicker";
import { AppLayout } from "@/components/layout/AppLayout";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { ThemePicker } from "@/components/ui/ThemePicker";
import { useToast } from "@/components/ui/Toast";
import { useAppContext } from "@/context/AppContext";
import { useCharacters } from "@/context/CharacterContext";
import { chatService, dataService, historyService, settingsService } from "@/services";
import type { BenchmarkResult, KvCacheQuant, Settings } from "@/services/types";
import {
	DEFAULT_THEME_ID,
	FONT_SCALES,
	type FontSize,
	SYSTEM_DARK_THEME_ID,
	SYSTEM_LIGHT_THEME_ID,
	SYSTEM_THEME_ID,
	getTheme,
	isFontSize,
	isSystemTheme,
	systemPrefersLight,
} from "@/theme/themes";
import { tokens } from "@/theme/tokens";
import { characterLabel } from "@/utils/characterLabel";
import { clearChatAssignments } from "@/utils/chatMeta";
import { parseCloudImport } from "@/utils/cloudImport";
import { isMac, isMobile, vibrate } from "@/utils/platform";
import { type Prefs, setPref, usePrefs } from "@/utils/prefs";
import { useWide } from "@/utils/useWide";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import styled from "styled-components";
import { AboutSection } from "./settings/AboutSection";
import { Field, GroupTitle, PressRow, Row, Rows, SwitchRow, TextSize } from "./settings/parts";

/**
 * Settings, one topic at a time. A wide window shows the topics beside the
 * one that is open; a phone shows the list first and opens each on its own
 * page. The address says which: /settings/privacy.
 */
const SECTIONS = [
	{ id: "appearance", label: "Appearance" },
	{ id: "chat", label: "Chat" },
	{ id: "privacy", label: "Privacy" },
	{ id: "data", label: "Your data" },
	{ id: "shortcuts", label: "Shortcuts", keyboardOnly: true },
	{ id: "advanced", label: "Advanced" },
	{ id: "about", label: "About" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

const Panes = styled.div`
  display: grid;
  grid-template-columns: 11rem minmax(0, 40rem);
  gap: clamp(2rem, 6vw, 5.5rem);
  max-width: 62rem;
  margin: 0 auto;
  padding: 2rem 2rem 5rem;
`;

const Topics = styled.nav`
  position: sticky;
  top: 2rem;
  align-self: start;
  display: grid;
  gap: 2px;
`;

const Topic = styled.button<{ $active: boolean }>`
  min-height: 40px;
  padding: 0 0.875rem;
  border: none;
  border-radius: ${tokens.borderRadius.lg};
  background: ${({ $active }) => ($active ? tokens.colors.surfaceContainerHigh : "transparent")};
  color: ${({ $active }) => ($active ? tokens.colors.onSurface : tokens.colors.onSurfaceVariant)};
  font-size: ${tokens.typography.fontSize.md};
  font-weight: ${tokens.typography.fontWeight.medium};
  text-align: left;
  cursor: pointer;
  transition: background ${tokens.transitions.fast}, color ${tokens.transitions.fast};

  &:hover { color: ${tokens.colors.onSurface}; }
`;

const Heading = styled.h1`
  margin-bottom: 1.75rem;
  font-family: ${tokens.typography.fontFamily.headline};
  font-size: ${tokens.typography.fontSize["3xl"]};
  font-weight: ${tokens.typography.fontWeight.semibold};
  letter-spacing: -0.025em;
  line-height: 1.2;
`;

const PhonePage = styled.div`
  padding: 1rem 1.25rem 3rem;
`;

const TopicRow = styled.button`
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 3.75rem;
  border: none;
  background: none;
  color: ${tokens.colors.onSurface};
  font: inherit;
  font-size: ${tokens.typography.fontSize.lg};
  font-weight: ${tokens.typography.fontWeight.medium};
  text-align: left;
  cursor: pointer;

  span { margin-left: auto; font-size: ${tokens.typography.fontSize.md}; font-weight: ${tokens.typography.fontWeight.regular}; }
  span, svg { color: ${tokens.colors.onSurfaceVariant}; }
`;

const Note = styled.p`
  padding: 1rem 0;
  font-size: ${tokens.typography.fontSize.base};
  line-height: 1.5;
  color: ${tokens.colors.onSurfaceVariant};
`;

const CONTEXT_CHOICES = [0, 2048, 4096, 8192, 16384, 32768];
const REPLY_CHOICES = [512, 1024, 2048, 4096, 8192];
const THREAD_CHOICES = Array.from({ length: 17 }, (_, i) => i);

const SIZES = Object.keys(FONT_SCALES) as FontSize[];
const SIZE_NAMES: Record<FontSize, string> = { small: "Small", medium: "Default", large: "Large", xlarge: "Extra large" };

/** A plain-language read of a writing speed, in tokens per second. */
function speedVerdict(tokensPerSecond: number): string {
	if (tokensPerSecond >= 20) return "Fast: answers appear quicker than you can read them.";
	if (tokensPerSecond >= 8) return "Comfortable: about reading speed.";
	if (tokensPerSecond >= 3) return "Slow but usable. A smaller model will feel much quicker.";
	return "Very slow on this device. Try a smaller model.";
}

/** Follows the device's light or dark setting while Settings is open. */
function useSystemPrefersLight(): boolean {
	return useSyncExternalStore((listener) => {
		const query = window.matchMedia("(prefers-color-scheme: light)");
		query.addEventListener("change", listener);
		return () => query.removeEventListener("change", listener);
	}, systemPrefersLight);
}

export function SettingsPage() {
	const prefs = usePrefs();
	const phone = isMobile();
	const wide = useWide();
	const { section: asked } = useParams();
	const mod = isMac() ? "⌘" : "Ctrl";
	const navigate = useNavigate();
	const {
		settings,
		settingsFailed,
		refreshSettings,
		updateSettings,
		activeModel,
		activeModelId,
		activeModelInfo,
		loadingModelId,
		loadModel,
		unloadModel,
	} = useAppContext();
	const { activeCharacter } = useCharacters();
	const { showConfirm } = useConfirm();
	const { showToast } = useToast();
	const [pickerOpen, setPickerOpen] = useState(false);
	const [busy, setBusy] = useState<"export" | "import" | "cloud" | null>(null);
	const cloudInput = useRef<HTMLInputElement>(null);
	const [gpuDraft, setGpuDraft] = useState<string | null>(null);
	const [autoThreads, setAutoThreads] = useState<number | null>(null);
	const [reloadingHere, setReloading] = useState(false);
	// The engine reload is unload + load; any load elsewhere counts too.
	const reloading = reloadingHere || loadingModelId !== null;
	const [testing, setTesting] = useState(false);
	const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);

	useEffect(() => {
		settingsService
			.getDeviceInfo()
			.then((info) => setAutoThreads(info.inference_threads))
			.catch(() => {});
	}, []);
	// Optimistic values shown while a write is in flight. Cleared when the
	// write settles, so a failed save snaps back to the stored value.
	const [pending, setPending] = useState<Partial<Settings>>({});

	const current = <K extends keyof Settings>(key: K): Settings[K] | undefined =>
		key in pending ? (pending[key] as Settings[K]) : settings?.[key];

	const save = async (patch: Partial<Settings>) => {
		setPending((p) => ({ ...p, ...patch }));
		try {
			await updateSettings(patch);
			return true;
		} catch {
			showToast("Couldn't save that setting.", "error");
			return false;
		} finally {
			setPending((p) => {
				const next = { ...p };
				for (const key of Object.keys(patch)) delete next[key as keyof Settings];
				return next;
			});
		}
	};

	const saveEngineSetting = async (patch: Partial<Settings>) => {
		if (testing || reloading) return;
		vibrate(5);
		setReloading(true);
		try {
			if (!(await save(patch))) return;
			setBenchmark(null);
			if (!activeModelId) return;
			await unloadModel();
			await loadModel(activeModelId);
			showToast(`${activeModel ?? "Model"} reloaded with the new setting`, "success");
		} catch (err) {
			showToast(
				typeof err === "string" ? err : err instanceof Error ? err.message : "Couldn't reload the model with that setting",
				"error",
			);
		} finally {
			setReloading(false);
		}
	};

	const handleSpeedTest = async () => {
		setTesting(true);
		setBenchmark(null);
		try {
			setBenchmark(await chatService.benchmarkModel());
		} catch (err) {
			showToast(typeof err === "string" ? err : "The speed test could not run", "error");
		} finally {
			setTesting(false);
		}
	};

	const handleClearHistory = async () => {
		const ok = await showConfirm({
			title: "Clear history",
			message: "Delete all chat history? This cannot be undone.",
			confirmLabel: "Delete all",
			cancelLabel: "Cancel",
			danger: true,
		});
		if (!ok) return;
		vibrate(15);
		try {
			await historyService.clearAllConversations();
			showToast("Chat history cleared", "info");
		} catch {
			showToast("Couldn't clear chat history", "error");
			return;
		}
		try {
			clearChatAssignments(window.localStorage);
		} catch {
			showToast("Couldn't clear the saved pins and folder assignments.", "error");
		}
	};

	const handleResetDefaults = async () => {
		const ok = await showConfirm({
			title: "Reset settings",
			message:
				"Restore every setting, including the theme, to its default? Your chats, models and custom characters are kept.",
			confirmLabel: "Reset",
			cancelLabel: "Cancel",
		});
		if (!ok) return;
		try {
			await settingsService.resetSettings();
			await refreshSettings();
			showToast("Settings reset to defaults", "success");
		} catch {
			showToast("Couldn't reset settings", "error");
		}
	};

	const handleExport = async () => {
		setBusy("export");
		try {
			if (await dataService.exportToFile()) showToast("Backup saved", "success");
		} catch (err) {
			showToast(err instanceof Error ? err.message : "Couldn't save the backup", "error");
		} finally {
			setBusy(null);
		}
	};

	const handleImport = async () => {
		setBusy("import");
		try {
			const before = (await historyService.getConversations()).length;
			const summary = await dataService.importFromFile();
			if (summary) {
				await refreshSettings();
				const added = (await historyService.getConversations()).length - before;
				showToast(
					added > 0
						? `Added ${added} new chat${added === 1 ? "" : "s"} from the backup`
						: "Nothing new: this backup's chats are already here",
					"success",
				);
			}
		} catch (err) {
			showToast(typeof err === "string" ? err : err instanceof Error ? err.message : "Couldn't import that file", "error");
		} finally {
			setBusy(null);
		}
	};

	const handleCloudImport = async (file: File) => {
		if (busy) return;
		setBusy("cloud");
		try {
			const conversations = parseCloudImport(await file.text());
			const existing = new Set((await historyService.getConversations()).map((chat) => chat.id.toLowerCase()));
			let imported = 0;
			let skipped = 0;
			let failed = 0;
			for (const chat of conversations) {
				const id = chat.id.toLowerCase();
				if (existing.has(id)) {
					skipped += 1;
					continue;
				}
				try {
					await historyService.saveConversation(chat);
					existing.add(id);
					imported += 1;
				} catch {
					failed += 1;
				}
			}
			const summary = [`${imported} imported`, ...(skipped ? [`${skipped} already saved`] : []),
				...(failed ? [`${failed} couldn't be saved`] : [])].join(", ");
			showToast(summary, failed ? "error" : "success");
		} catch (err) {
			showToast(err instanceof Error ? err.message : "Couldn't import those conversations.", "error");
		} finally {
			setBusy(null);
		}
	};
	const prefersLight = useSystemPrefersLight();

	const topics = SECTIONS.filter((s) => !("keyboardOnly" in s && phone));
	const open: SectionId | null = topics.find((s) => s.id === asked)?.id ?? (wide ? "appearance" : null);
	// An address that names no topic: show the list rather than a blank page.
	if (asked && asked !== open) return <Navigate to="/settings" replace />;

	if (!settings) {
		return (
			<AppLayout title="Settings">
				<PhonePage>
					{settingsFailed ? (
						<PressRow title="Settings couldn't be loaded" sub="Press to try again" onClick={() => refreshSettings()} />
					) : (
						<span role="status" aria-label="Loading settings" />
					)}
				</PhonePage>
			</AppLayout>
		);
	}

	const engineBusy = reloading || testing;
	const contextSize = current("context_size") ?? 0;
	const maxReplyTokens = current("max_tokens") ?? 512;
	const gpuLayers = current("gpu_layers") ?? 0;

	const storedTheme = current("theme") ?? DEFAULT_THEME_ID;
	const followsDevice = isSystemTheme(storedTheme);
	const theme = getTheme(followsDevice ? (prefersLight ? SYSTEM_LIGHT_THEME_ID : SYSTEM_DARK_THEME_ID) : storedTheme);
	const storedSize = current("font_size");
	const size: FontSize = isFontSize(storedSize) ? storedSize : "medium";
	const offline = current("air_gap") ?? false;

	/** A switch for one stored setting. */
	const flag = (key: "wifi_only" | "save_history" | "show_speed" | "air_gap" | "strip_thinking_history", title: string, sub?: string, unset = false) => (
		<SwitchRow
			title={title}
			sub={sub}
			on={current(key) ?? unset}
			disabled={key in pending}
			onChange={(on) => {
				vibrate(5);
				void save({ [key]: on });
			}}
		/>
	);
	/** A switch for a preference kept only on this device. */
	const pref = (
		key: { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs],
		title: string,
		sub?: string,
	) => <SwitchRow title={title} sub={sub} on={prefs[key]} onChange={(on) => setPref(key, on)} />;

	const views: Record<SectionId, () => React.ReactNode> = {
		appearance: () => (
			<>
				<GroupTitle>Theme</GroupTitle>
				<ThemePicker value={theme.id} onChange={(id) => save({ theme: id })} />
				<div style={{ marginTop: "1rem" }}>
					<SwitchRow
						title="Match my device"
						sub="Graphite when it is dark, Paper when it is light"
						on={followsDevice}
						onChange={(on) => save({ theme: on ? SYSTEM_THEME_ID : theme.id })}
					/>
				</div>
				<GroupTitle>Text size</GroupTitle>
				<TextSize
					stops={SIZES.map((s) => SIZE_NAMES[s])}
					at={SIZES.indexOf(size)}
					onChange={(at) => save({ font_size: SIZES[at] })}
				/>
			</>
		),
		chat: () => (
			<Rows>
				<PressRow
					title="Who you talk to"
					sub={characterLabel(activeCharacter)}
					onClick={() => setPickerOpen(true)}
					opens
				/>
				{flag("save_history", "Save chats", "On this device only")}
				{pref("showStarters", "Suggestions", "Ideas on a new chat")}
				{pref("friendsLearn", "Friends remember", "What you tell them, on this device")}
				{/* The phone app sends no notifications. */}
				{!phone && pref("notifyReplies", "Tell me when it's ready", "A notification, without the reply")}
				{pref("autoCopy", "Copy replies", "Straight to the clipboard")}
				{/* Touch keyboards always add a line on Enter, so this is desktop only. */}
				{!phone &&
					pref(
						"enterSends",
						"Send with Enter",
						prefs.enterSends ? "Shift+Enter adds a new line" : `${mod}+Enter sends, Enter adds a line`,
					)}
				{/* A phone screen is narrower than either width. */}
				{!phone && (
					<SwitchRow
						title="Wide chat"
						sub="Uses more of a large window"
						on={prefs.chatWidth === "wide"}
						onChange={(on) => setPref("chatWidth", on ? "wide" : "comfortable")}
					/>
				)}
				{flag("show_speed", "Show speed", "Under each reply")}
				{pref("showPrivacyNote", "Privacy note", "Under the message box")}
			</Rows>
		),
		privacy: () => (
			<>
				<Rows>
					{flag("air_gap", "Offline mode", "Blocks downloads, Gmail and GitHub")}
					{phone && flag("wifi_only", "Download on WiFi only", "Never use mobile data for models")}
				</Rows>
				<Note>No account, no tracking. Your chats never leave this device.</Note>
			</>
		),
		data: () => (
			<Rows>
				<PressRow
					title={busy === "export" ? "Saving…" : "Save a backup"}
					sub="Chats and characters, in one file"
					onClick={handleExport}
					disabled={busy !== null}
				/>
				<PressRow
					title={busy === "import" ? "Opening…" : "Open a backup"}
					sub="Adds to what is already here"
					onClick={handleImport}
					disabled={busy !== null}
				/>
				<PressRow
					title={busy === "cloud" ? "Bringing them in…" : "Bring chats from ChatGPT or Claude"}
					sub="From their export file (.json)"
					onClick={() => cloudInput.current?.click()}
					disabled={busy !== null}
				/>
				<PressRow title="Reset settings" sub="Your chats are kept" onClick={handleResetDefaults} />
				<PressRow title="Delete all chats" sub="This cannot be undone" onClick={handleClearHistory} danger />
			</Rows>
		),
		shortcuts: () => (
			<Rows>
				{(
					[
						["Go anywhere", mod, "K"],
						["New chat", mod, "N"],
						["Search chats", mod, "Shift", "F"],
						["Find in this chat", mod, "F"],
						["Hide the sidebar", mod, "B"],
						["Settings", mod, ","],
						["Commands, in the message box", "/"],
						["Earlier messages", "↑"],
						["Stop a reply", "Esc"],
					] as const
				).map(([title, ...keys]) => (
					<Row key={title} title={title}>
						{keys.map((key) => (
							<kbd key={key}>{key}</kbd>
						))}
					</Row>
				))}
			</Rows>
		),
		advanced: () => (
			<Rows>
				<PressRow
					title={testing ? "Measuring…" : reloading ? "Reloading the model…" : "Run a speed test"}
					sub={
						benchmark
							? `${benchmark.tokens_per_second.toFixed(1)} tokens a second. ${speedVerdict(benchmark.tokens_per_second)}`
							: activeModel
								? "Takes about 15 seconds"
								: "Needs a model in use"
					}
					onClick={handleSpeedTest}
					disabled={!activeModelId || engineBusy}
				/>
				<Row
					title="Chat memory"
					sub={
						activeModelInfo
							? `Now ${activeModelInfo.context_length.toLocaleString()} tokens. More uses more RAM`
							: "More uses more RAM"
					}
				>
					<Field
						aria-label="Chat memory"
						value={contextSize}
						disabled={engineBusy}
						onChange={(e) => void saveEngineSetting({ context_size: Number(e.target.value) })}
					>
						{!CONTEXT_CHOICES.includes(contextSize) && (
							<option value={contextSize}>{contextSize.toLocaleString()} tokens</option>
						)}
						{CONTEXT_CHOICES.map((value) => (
							<option key={value} value={value}>
								{value ? `${value.toLocaleString()} tokens` : "Auto"}
							</option>
						))}
					</Field>
				</Row>
				<Row title="Longest reply" sub="Characters can set their own">
					<Field
						aria-label="Longest reply"
						value={maxReplyTokens}
						disabled={"max_tokens" in pending}
						onChange={(e) => void save({ max_tokens: Number(e.target.value) })}
					>
						{!REPLY_CHOICES.includes(maxReplyTokens) && (
							<option value={maxReplyTokens}>{maxReplyTokens.toLocaleString()} tokens</option>
						)}
						{REPLY_CHOICES.map((value) => (
							<option key={value} value={value}>
								{value.toLocaleString()} tokens
							</option>
						))}
					</Field>
				</Row>
				<Row title="Memory precision" sub="Lower saves RAM. Also called KV cache">
					<Field
						aria-label="Memory precision"
						value={current("kv_cache_quant") ?? "q8_0"}
						disabled={engineBusy}
						onChange={(e) => void saveEngineSetting({ kv_cache_quant: e.target.value as KvCacheQuant })}
					>
						<option value="q8_0">Balanced (Q8_0)</option>
						<option value="f16">Full (F16)</option>
						<option value="q4_0">Compact (Q4_0)</option>
					</Field>
				</Row>
				<Row title="Graphics card layers" sub="0 uses the processor only">
					<Field
						as="input"
						type="number"
						style={{ width: "5rem" }}
						aria-label="Graphics card layers"
						min={0}
						max={99}
						step={1}
						value={gpuDraft ?? gpuLayers}
						disabled={engineBusy}
						onChange={(e) => setGpuDraft(e.currentTarget.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter") e.currentTarget.blur();
						}}
						onBlur={() => {
							setGpuDraft(null);
							if (!gpuDraft) return;
							const value = Math.min(99, Math.max(0, Math.round(Number(gpuDraft))));
							if (value !== gpuLayers) void saveEngineSetting({ gpu_layers: value });
						}}
					/>
				</Row>
				<Row title="Processor threads" sub={autoThreads ? `Auto uses ${autoThreads}` : undefined}>
					<Field
						aria-label="Processor threads"
						value={current("threads") ?? 0}
						disabled={engineBusy}
						onChange={(e) => void saveEngineSetting({ threads: Number(e.target.value) })}
					>
						{THREAD_CHOICES.map((value) => (
							<option key={value} value={value}>
								{value || "Auto"}
							</option>
						))}
					</Field>
				</Row>
				<SwitchRow
					title="Flash attention"
					sub="Faster, and uses less memory"
					on={current("flash_attention") ?? true}
					disabled={"flash_attention" in pending || engineBusy}
					onChange={(on) => void saveEngineSetting({ flash_attention: on })}
				/>
				{flag("strip_thinking_history", "Forget its thinking", "Leaves past reasoning out of new questions", true)}
			</Rows>
		),
		about: () => <AboutSection />,
	};

	/** What the phone's list says beside a topic, when there is something to say. */
	const summary: Partial<Record<SectionId, string>> = {
		appearance: followsDevice ? "Matches device" : theme.name,
		chat: characterLabel(activeCharacter),
		privacy: offline ? "Offline mode" : undefined,
	};

	const label = topics.find((s) => s.id === open)?.label ?? "Settings";
	const outside = (
		<>
			<input
				hidden
				ref={cloudInput}
				type="file"
				accept=".json,application/json"
				onChange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = "";
					if (file) void handleCloudImport(file);
				}}
			/>
			<CharacterPicker open={pickerOpen} onClose={() => setPickerOpen(false)} />
		</>
	);

	if (!wide) {
		return (
			<AppLayout title={label} back={open ? "/settings" : undefined}>
				<PhonePage>
					{open ? (
						views[open]()
					) : (
						<Rows>
							{topics.map((topic) => (
								<TopicRow key={topic.id} type="button" onClick={() => navigate(`/settings/${topic.id}`)}>
									{topic.label}
									<span>{summary[topic.id]}</span>
									<Icon name="chevron_right" size={20} />
								</TopicRow>
							))}
						</Rows>
					)}
				</PhonePage>
				{outside}
			</AppLayout>
		);
	}

	return (
		<AppLayout title="Settings">
			<Panes>
				<Topics aria-label="Settings">
					{topics.map((topic) => (
						<Topic
							key={topic.id}
							type="button"
							$active={topic.id === open}
							aria-current={topic.id === open ? "page" : undefined}
							onClick={() => navigate(`/settings/${topic.id}`, { replace: true })}
						>
							{topic.label}
						</Topic>
					))}
				</Topics>
				<section aria-label={label}>
					<Heading>{label}</Heading>
					{open && views[open]()}
				</section>
			</Panes>
			{outside}
		</AppLayout>
	);
}
