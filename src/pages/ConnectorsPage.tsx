import { AppLayout } from "@/components/layout/AppLayout";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { useAppContext } from "@/context/AppContext";
import { pickFolder, readFolder } from "@/services/connectorService";
import { alpha } from "@/theme/alpha";
import { tokens } from "@/theme/tokens";
import {
	addDocuments,
	addFolder,
	connectGmail,
	connectRepo,
	disconnectGmail,
	removeDoc,
	removeFolder,
	removeRepo,
	setDocEnabled,
	setFolderEnabled,
	setGmailEnabled,
	setRepoEnabled,
	useConnectors,
} from "@/utils/connectors";
import { isMac, isMobile } from "@/utils/platform";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import styled from "styled-components";

/**
 * Connectors: real working sources the assistant reads from locally.
 * - Local folders (persistent full-text index + PDF/DOCX/Markdown extraction)
 * - Gmail (Read-only IMAP)
 * - GitHub (Public repositories, issues & PRs)
 * - Local Documents (Instant file picker for .txt, .md, .csv, .json)
 */

interface Connector {
	id: "files" | "gmail" | "github";
	name: string;
	icon: string;
	description: string;
	online?: boolean;
}

const CONNECTORS: Connector[] = [
	{
		id: "files",
		name: "Local folders",
		icon: "folder_open",
		description: "Your own files, PDF and Word included",
	},
	{
		id: "gmail",
		name: "Gmail",
		icon: "mail",
		description: "Your newest emails",
		online: true,
	},
	{
		id: "github",
		name: "GitHub",
		icon: "github",
		description: "Public projects, with their issues and pull requests",
		online: true,
	},
];

const Page = styled.div`
	max-width: 44rem;
	margin: 0 auto;
	padding: clamp(1.5rem, 4vw, 2.5rem) 1.25rem 3rem;
`;

const Intro = styled.p`
	margin: 0 0 1rem;
	font-size: ${tokens.typography.fontSize.base};
	line-height: 1.6;
	color: ${tokens.colors.onSurfaceVariant};
`;

const AirGapBanner = styled.div`
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 0.75rem;
	margin-bottom: 1.125rem;
	padding: 0.8rem 1rem;
	border-radius: ${tokens.borderRadius.lg};
	background: ${alpha(tokens.colors.secondary, "14")};
	border: 1px solid ${alpha(tokens.colors.secondary, "45")};
	color: ${tokens.colors.onSurface};
	font-size: ${tokens.typography.fontSize.sm};
	line-height: 1.45;
`;

const AirGapText = styled.div`
	display: flex;
	align-items: flex-start;
	gap: 0.5rem;
	flex: 1;
	min-width: 14rem;

	strong {
		font-weight: ${tokens.typography.fontWeight.bold};
		color: ${tokens.colors.secondary};
	}
`;

const AirGapBtn = styled.button`
	padding: 0.375rem 0.75rem;
	border-radius: ${tokens.borderRadius.md};
	border: 1px solid ${tokens.colors.outlineVariant};
	background: ${tokens.colors.surfaceContainerHigh};
	color: ${tokens.colors.onSurface};
	font-size: ${tokens.typography.fontSize.xs};
	font-weight: ${tokens.typography.fontWeight.semibold};
	cursor: pointer;

	&:hover {
		background: ${tokens.colors.surfaceContainerHighest};
	}
`;

const List = styled.div`
	display: grid;

	> * + * { border-top: 1px solid ${tokens.colors.outlineVariant}; }
`;

const Entry = styled.div`
	display: grid;
	gap: 1rem;
	padding: 1.125rem 0;
`;

const EntryTop = styled.div`
	display: flex;
	align-items: center;
	gap: 1rem;
`;

const Tile = styled.span`
	display: inline-flex;
	color: ${tokens.colors.onSurfaceVariant};
	flex-shrink: 0;
`;

const Name = styled.div`
	display: flex;
	flex-direction: column;
	min-width: 0;
	flex: 1;

	strong {
		font-size: ${tokens.typography.fontSize.base};
		font-weight: ${tokens.typography.fontWeight.semibold};
		color: ${tokens.colors.onSurface};
	}

	span {
		font-size: ${tokens.typography.fontSize.sm};
		color: ${tokens.colors.onSurfaceVariant};
	}
`;

const Description = styled.p`
	margin: 0;
	font-size: ${tokens.typography.fontSize.sm};
	line-height: 1.5;
	color: ${tokens.colors.onSurfaceVariant};
`;

const ConnectBtn = styled.button`
	height: 32px;

	@media (pointer: coarse) {
		height: 36px;
		padding: 0 0.875rem;
	}

	padding: 0 0.75rem;
	border: 1px solid ${tokens.colors.outlineVariant};
	border-radius: ${tokens.borderRadius.lg};
	background: ${tokens.colors.surfaceContainerHigh};
	color: ${tokens.colors.onSurface};
	font-size: ${tokens.typography.fontSize.sm};
	font-weight: ${tokens.typography.fontWeight.semibold};
	cursor: pointer;
	flex-shrink: 0;
	transition: background ${tokens.transitions.fast};

	&:hover:not(:disabled) {
		background: ${tokens.colors.surfaceContainerHighest};
	}
	&:disabled {
		opacity: 0.55;
		cursor: default;
	}
`;

const Badge = styled.span`
	display: inline-flex;
	align-items: center;
	gap: 0.25rem;
	height: 24px;
	padding: 0 0.5rem;
	border-radius: ${tokens.borderRadius.circle};
	background: ${alpha(tokens.colors.secondary, "1f")};
	color: ${tokens.colors.secondary};
	font-family: ${tokens.typography.fontFamily.mono};
	font-size: 0.6875rem;
	font-weight: ${tokens.typography.fontWeight.semibold};
	flex-shrink: 0;
`;

const Heading = styled.h2`
	margin: 1.5rem 0 0.625rem;
	font-size: ${tokens.typography.fontSize.sm};
	font-weight: ${tokens.typography.fontWeight.bold};
	color: ${tokens.colors.onSurfaceVariant};
`;

const FolderList = styled.div`
	display: flex;
	flex-direction: column;
	border: 1px solid ${tokens.colors.outlineVariant};
	border-radius: ${tokens.borderRadius.xl};
	overflow: hidden;
`;

const FolderRow = styled.div`
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 0.75rem;
	padding: 0.75rem 1rem;
	background: ${tokens.colors.surfaceContainerLow};

	& + & {
		border-top: 1px solid ${tokens.colors.outlineVariant};
	}
`;

const FolderText = styled.div`
	display: flex;
	flex-direction: column;
	min-width: 0;
	flex: 1;

	strong {
		font-size: ${tokens.typography.fontSize.sm};
		font-weight: ${tokens.typography.fontWeight.semibold};
		color: ${tokens.colors.onSurface};
	}

	span {
		font-size: ${tokens.typography.fontSize.xs};
		color: ${tokens.colors.onSurfaceVariant};
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
`;

const AskChatBtn = styled.button`
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
	height: 28px;
	padding: 0 0.625rem;
	border-radius: ${tokens.borderRadius.md};
	border: 1px solid ${alpha(tokens.colors.primary, "55")};
	background: ${alpha(tokens.colors.primary, "14")};
	color: ${tokens.colors.primary};
	font-size: ${tokens.typography.fontSize.xs};
	font-weight: ${tokens.typography.fontWeight.semibold};
	cursor: pointer;
	flex-shrink: 0;
	transition: background ${tokens.transitions.fast};

	&:hover {
		background: ${alpha(tokens.colors.primary, "24")};
	}
`;

const Switch = styled.button<{ $on: boolean }>`
	position: relative;
	width: 36px;
	height: 20px;
	border: none;
	border-radius: 10px;
	background: ${({ $on }) =>
		$on ? tokens.colors.primary : tokens.colors.surfaceContainerHighest};
	cursor: pointer;
	flex-shrink: 0;
	transition: background ${tokens.transitions.fast};

	&::after {
		content: "";
		position: absolute;
		top: 2px;
		left: ${({ $on }) => ($on ? "18px" : "2px")};
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: #ffffff;
		transition: left ${tokens.transitions.fast};
	}
`;

const IconBtn = styled.button`
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 30px;
	height: 30px;
	flex-shrink: 0;

	@media (pointer: coarse) {
		width: 40px;
		height: 40px;
	}
	border: none;
	border-radius: ${tokens.borderRadius.lg};
	background: transparent;
	color: ${tokens.colors.onSurfaceVariant};
	cursor: pointer;

	&:hover {
		background: ${tokens.colors.surfaceContainerHighest};
		color: ${tokens.colors.onSurface};
	}
`;

const Form = styled.form`
	display: flex;
	flex-direction: column;
	gap: 0.625rem;
	max-width: 28rem;
	margin-left: calc(20px + 1rem);

	@media (max-width: 599px) { margin-left: 0; }
`;

const Field = styled.input`
	height: 36px;

	/* 16px keeps mobile browsers from zooming into the field. */
	@media (pointer: coarse) {
		height: 42px;
		font-size: 1rem;
	}

	padding: 0 0.75rem;
	border: 1px solid ${tokens.colors.outlineVariant};
	border-radius: ${tokens.borderRadius.lg};
	background: ${tokens.colors.surfaceContainerLowest};
	color: ${tokens.colors.onSurface};
	font-size: ${tokens.typography.fontSize.sm};
	font-family: inherit;
	outline: none;

	&:focus {
		border-color: ${tokens.colors.primary};
	}
	&::placeholder {
		color: ${tokens.colors.outline};
	}
`;

const FormRow = styled.div`
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 0.5rem;
`;

const LinkBtn = styled.button`
	padding: 0;
	border: none;
	background: transparent;
	color: ${tokens.colors.primary};
	font-size: ${tokens.typography.fontSize.xs};
	cursor: pointer;
	text-align: left;

	&:hover {
		text-decoration: underline;
	}
`;

const PrimaryBtn = styled(ConnectBtn)`
	background: ${tokens.colors.primary};
	border-color: ${tokens.colors.primary};
	color: ${tokens.colors.onPrimaryFixed};

	&:hover:not(:disabled) {
		background: ${tokens.colors.primaryDim};
	}
	&:disabled {
		opacity: 0.6;
		cursor: default;
	}
`;

const HiddenInput = styled.input`
	display: none;
`;

export function ConnectorsPage() {
	const navigate = useNavigate();
	const { settings } = useAppContext();
	const { showToast } = useToast();
	const { folders, docs, gmail, repos } = useConnectors();
	const [openForm, setOpenForm] = useState<"gmail" | "github" | null>(null);
	const [email, setEmail] = useState("");
	const [appPassword, setAppPassword] = useState("");
	const [repoInput, setRepoInput] = useState("");
	const [working, setWorking] = useState(false);
	const [picking, setPicking] = useState(false);
	const fileInput = useRef<HTMLInputElement>(null);
	const phone = isMobile();
	const airGapped = Boolean(settings?.air_gap);

	const submitGmail = async (e: React.FormEvent) => {
		e.preventDefault();
		setWorking(true);
		try {
			const mails = await connectGmail(email, appPassword);
			setAppPassword("");
			setOpenForm(null);
			showToast(
				`Gmail connected: read your ${mails.length} newest emails`,
				"success",
			);
		} catch (err) {
			showToast(err instanceof Error ? err.message : String(err), "error");
		} finally {
			setWorking(false);
		}
	};

	const submitRepo = async (e: React.FormEvent) => {
		e.preventDefault();
		setWorking(true);
		try {
			const snap = await connectRepo(repoInput);
			setRepoInput("");
			setOpenForm(null);
			showToast(
				`Connected ${snap.repo}: ${snap.open_items.length} open issues and pull requests`,
				"success",
			);
		} catch (err) {
			showToast(err instanceof Error ? err.message : String(err), "error");
		} finally {
			setWorking(false);
		}
	};

	const connectFolder = async () => {
		setPicking(true);
		try {
			const path = await pickFolder();
			if (!path) return;
			const snapshot = await readFolder(path);
			if (snapshot.total_files === 0) {
				showToast(
					isMac()
						? `Neurix couldn't see any files in ${snapshot.name}. If macOS asked for access, allow it, or check System Settings › Privacy & Security › Files and Folders.`
						: `Neurix couldn't see any files in ${snapshot.name}.`,
					"error",
				);
				return;
			}
			addFolder(snapshot);
			const skipped = snapshot.unreadable.length;
			showToast(
				`Connected ${snapshot.name}: ${snapshot.text_files.length} readable files${
					skipped > 0
						? `, ${skipped} skipped (images, scans and other formats)`
						: ""
				}${snapshot.partial ? ". The folder is very large, so only part of it can be searched" : ""}`,
				"success",
			);
		} catch (err) {
			showToast(err instanceof Error ? err.message : String(err), "error");
		} finally {
			setPicking(false);
		}
	};

	const onFilesPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const files = Array.from(e.target.files ?? []);
		e.target.value = "";
		if (files.length === 0) return;
		setPicking(true);
		try {
			const { added, skipped } = await addDocuments(files);
			if (added.length > 0) {
				const names =
					added.length === 1 ? added[0].name : `${added.length} documents`;
				const note =
					skipped.length === 0
						? ""
						: skipped.length === 1
							? `. Skipped ${skipped[0]}, which isn't text`
							: `. Skipped ${skipped.length} files that aren't text`;
				showToast(`Added ${names}${note}`, "success");
			} else {
				showToast(
					"Those files aren't text. Pick .txt, .md, .csv or .json files.",
					"error",
				);
			}
		} finally {
			setPicking(false);
		}
	};

	const askWithFolder = (path: string, enabled: boolean) => {
		if (!enabled) setFolderEnabled(path, true);
		navigate("/chat", { state: { freshChat: true } });
	};

	const askWithRepo = (repo: string, enabled: boolean) => {
		if (!enabled) setRepoEnabled(repo, true);
		navigate("/chat", { state: { freshChat: true } });
	};

	const askWithDoc = (id: string, enabled: boolean) => {
		if (!enabled) setDocEnabled(id, true);
		navigate("/chat", { state: { freshChat: true } });
	};

	const countBadge = (n: number) =>
		n > 0 && (
			<Badge>
				<Icon name="check" size={12} />
				{n}
			</Badge>
		);

	const actions = (c: Connector) => {
		switch (c.id) {
			case "files":
				return (
					<>
						{countBadge(folders.length)}
						<ConnectBtn
							type="button"
							onClick={connectFolder}
							disabled={picking}
						>
							{folders.length > 0 ? "Add" : "Connect"}
						</ConnectBtn>
					</>
				);
			case "gmail":
				return (
					<>
						{gmail?.signedIn && (
							<Badge>
								<Icon name="check" size={12} />
								On
							</Badge>
						)}
						<ConnectBtn
							type="button"
							onClick={() =>
								setOpenForm(openForm === "gmail" ? null : "gmail")
							}
						>
							{gmail?.signedIn
								? "Change"
								: gmail
									? "Sign in again"
									: "Connect"}
						</ConnectBtn>
					</>
				);
			case "github":
				return (
					<>
						{countBadge(repos.length)}
						<ConnectBtn
							type="button"
							onClick={() =>
								setOpenForm(openForm === "github" ? null : "github")
							}
						>
							{repos.length > 0 ? "Add" : "Connect"}
						</ConnectBtn>
					</>
				);
		}
	};

	const entry = (c: Connector) => (
			<Entry key={c.id}>
				<EntryTop>
					<Tile>
						<Icon name={c.icon} size={20} />
					</Tile>
					<Name>
						<strong>{c.name}</strong>
						<span>{c.description}</span>
					</Name>
					{actions(c)}
				</EntryTop>
				{c.id === "gmail" && openForm === "gmail" && (
					<Form onSubmit={submitGmail}>
						<Field
							type="email"
							inputMode="email"
							placeholder="you@gmail.com"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							required
							autoComplete="off"
							autoCapitalize="none"
						/>
						<Field
							type="password"
							placeholder="App password (16 letters)"
							value={appPassword}
							onChange={(e) => setAppPassword(e.target.value)}
							required
							autoComplete="off"
							autoCapitalize="none"
						/>
						<LinkBtn
							type="button"
							onClick={() =>
								openUrl("https://myaccount.google.com/apppasswords").catch(
									() => {},
								)
							}
						>
							Create an app password in your Google account (needs 2-Step
							Verification)
						</LinkBtn>
						<FormRow>
							<PrimaryBtn type="submit" disabled={working || airGapped}>
								{working ? "Checking…" : "Connect Gmail"}
							</PrimaryBtn>
							<Description>
								{airGapped
									? "Paused while offline mode is on."
									: phone
										? "Read only. The password stays in memory until the app closes."
										: "Read only. The password stays in memory until you quit."}
							</Description>
						</FormRow>
					</Form>
				)}
				{c.id === "github" && openForm === "github" && (
					<Form onSubmit={submitRepo}>
						<Field
							placeholder="owner/repository, e.g. Razee4315/neurix"
							value={repoInput}
							onChange={(e) => setRepoInput(e.target.value)}
							required
							autoComplete="off"
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
						/>
						<FormRow>
							<PrimaryBtn type="submit" disabled={working || airGapped}>
								{working ? "Reading…" : "Connect repository"}
							</PrimaryBtn>
							<Description>
								{airGapped
									? "Paused while offline mode is on."
									: "Public repositories."}
							</Description>
						</FormRow>
					</Form>
				)}
			</Entry>
	);

	const hasAnyConnected =
		folders.length > 0 || docs.length > 0 || Boolean(gmail) || repos.length > 0;

	return (
		<AppLayout title="Connectors">
			<Page>
				<HiddenInput
					ref={fileInput}
					type="file"
					multiple
					onChange={onFilesPicked}
				/>
				<Intro>
					Let Neurix read your own things. It never changes them.
				</Intro>

				{airGapped && (
					<AirGapBanner role="status">
						<AirGapText>
							<Icon
								name="enhanced_encryption"
								size={16}
								color={tokens.colors.secondary}
							/>
							<span>
								Offline mode is on, so Gmail and GitHub are paused.
							</span>
						</AirGapText>
						<AirGapBtn type="button" onClick={() => navigate("/settings/privacy")}>
							Change
						</AirGapBtn>
					</AirGapBanner>
				)}

				<List>
					{/* A phone cannot share a whole folder; there it is Documents instead. */}
					{CONNECTORS.filter((c) => !(phone && c.id === "files")).map(entry)}
					<Entry>
						<EntryTop>
							<Tile>
								<Icon name="description" size={20} />
							</Tile>
							<Name>
								<strong>Documents</strong>
								<span>Text, Markdown, CSV or JSON</span>
							</Name>
							{countBadge(docs.length)}
							<ConnectBtn
								type="button"
								onClick={() => fileInput.current?.click()}
								disabled={picking}
							>
								{docs.length > 0 ? "Add files" : "Pick files"}
							</ConnectBtn>
						</EntryTop>
					</Entry>
				</List>

				{hasAnyConnected && (
					<>
						{!phone && folders.length > 0 && (
							<>
								<Heading>Folders</Heading>
								<FolderList>
									{folders.map((f) => (
										<FolderRow key={f.path}>
											<Icon
												name="folder_open"
												size={18}
												color={tokens.colors.primary}
											/>
											<FolderText>
												<strong>{f.name}</strong>
												<span title={f.path}>
													{f.textFiles} readable of {f.files} files · {f.path}
												</span>
											</FolderText>
											<AskChatBtn
												type="button"
												onClick={() => askWithFolder(f.path, f.enabled)}
											>
												<Icon name="chat" size={12} />
												Ask in chat
											</AskChatBtn>
											<Switch
												type="button"
												role="switch"
												$on={f.enabled}
												aria-checked={f.enabled}
												aria-label={`Use ${f.name} in chats`}
												title={
													f.enabled ? "Used in chats" : "Not used in chats"
												}
												onClick={() => setFolderEnabled(f.path, !f.enabled)}
											/>
											<IconBtn
												type="button"
												aria-label={`Disconnect ${f.name}`}
												title="Disconnect"
												onClick={() => removeFolder(f.path)}
											>
												<Icon name="close" size={16} />
											</IconBtn>
										</FolderRow>
									))}
								</FolderList>
							</>
						)}

						{docs.length > 0 && (
							<>
								<Heading>Documents</Heading>
								<FolderList>
									{docs.map((d) => (
										<FolderRow key={d.id}>
											<Icon
												name="description"
												size={18}
												color={tokens.colors.primary}
											/>
											<FolderText>
												<strong>{d.name}</strong>
												<span>
													{d.text.length.toLocaleString()} characters
													{d.truncated ? ", the start of a longer file" : ""}
												</span>
											</FolderText>
											<AskChatBtn
												type="button"
												onClick={() => askWithDoc(d.id, d.enabled)}
											>
												<Icon name="chat" size={12} />
												Ask in chat
											</AskChatBtn>
											<Switch
												type="button"
												role="switch"
												$on={d.enabled}
												aria-checked={d.enabled}
												aria-label={`Use ${d.name} in chats`}
												onClick={() => setDocEnabled(d.id, !d.enabled)}
											/>
											<IconBtn
												type="button"
												title="Remove"
												aria-label={`Remove ${d.name}`}
												onClick={() => removeDoc(d.id)}
											>
												<Icon name="close" size={16} />
											</IconBtn>
										</FolderRow>
									))}
								</FolderList>
							</>
						)}

						{(gmail || repos.length > 0) && (
							<>
								<Heading>Accounts and projects</Heading>
								<FolderList>
									{gmail && (
										<FolderRow>
											<Icon
												name="mail"
												size={18}
												color={tokens.colors.primary}
											/>
											<FolderText>
												<strong>Gmail · {gmail.email}</strong>
												<span>
													{gmail.signedIn
														? "Newest emails, read only"
														: "Sign in again to use it (password is not stored)"}
												</span>
											</FolderText>
											<Switch
												type="button"
												role="switch"
												$on={gmail.enabled}
												aria-checked={gmail.enabled}
												aria-label="Use Gmail in chats"
												onClick={() => setGmailEnabled(!gmail.enabled)}
											/>
											<IconBtn
												type="button"
												title="Disconnect"
												aria-label="Disconnect Gmail"
												onClick={disconnectGmail}
											>
												<Icon name="close" size={16} />
											</IconBtn>
										</FolderRow>
									)}
									{repos.map((r) => (
										<FolderRow key={r.repo}>
											<Icon
												name="github"
												size={18}
												color={tokens.colors.primary}
											/>
											<FolderText>
												<strong>{r.repo}</strong>
												<span>{r.description || "Public repository"}</span>
											</FolderText>
											<AskChatBtn
												type="button"
												onClick={() => askWithRepo(r.repo, r.enabled)}
											>
												<Icon name="chat" size={12} />
												Ask in chat
											</AskChatBtn>
											<Switch
												type="button"
												role="switch"
												$on={r.enabled}
												aria-checked={r.enabled}
												aria-label={`Use ${r.repo} in chats`}
												onClick={() => setRepoEnabled(r.repo, !r.enabled)}
											/>
											<IconBtn
												type="button"
												title="Disconnect"
												aria-label={`Disconnect ${r.repo}`}
												onClick={() => removeRepo(r.repo)}
											>
												<Icon name="close" size={16} />
											</IconBtn>
										</FolderRow>
									))}
								</FolderList>
							</>
						)}
					</>
				)}
			</Page>
		</AppLayout>
	);
}
