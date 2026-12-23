import { AppLayout } from "@/components/layout/AppLayout";
import { DetailsList } from "@/components/ui/DetailsList";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { LoadingOverlay } from "@/components/ui/LoadingOverlay";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { useAppContext } from "@/context/AppContext";
import { useDownloads } from "@/context/DownloadContext";
import { canDownloadInBackground } from "@/services/androidBridge";
import type { ModelInfo } from "@/services/types";
import { alpha } from "@/theme/alpha";
import { tokens } from "@/theme/tokens";
import { HANDOFF_DELAY_MS, handoffTarget } from "@/utils/downloadHandoff";
import { formatBytes, formatEta, formatSpeed } from "@/utils/format";
import { isMobile, vibrate } from "@/utils/platform";
import { useCatalogModel } from "@/utils/useCatalogModel";
import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import styled from "styled-components";

const Page = styled.div`
  min-height: 100%;
  max-width: 40rem;
  margin: 0 auto;
  padding: 2rem 1.5rem 12vh;
  display: flex;
  flex-direction: column;
  justify-content: center;
`;

const Title = styled.h1`
  font-family: ${tokens.typography.fontFamily.headline};
  font-size: ${tokens.typography.fontSize.xl};
  font-weight: ${tokens.typography.fontWeight.semibold};
  color: ${tokens.colors.onSurface};
`;

const Percent = styled.p<{ $quiet: boolean }>`
  margin: 0.25rem 0 clamp(1.25rem, 4vh, 2rem);
  font-family: ${tokens.typography.fontFamily.headline};
  font-size: clamp(4.5rem, 20vw, 7.5rem);
  font-weight: ${tokens.typography.fontWeight.bold};
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.05em;
  line-height: 1;
  color: ${({ $quiet }) => ($quiet ? tokens.colors.onSurfaceVariant : tokens.colors.onSurface)};

  small {
    font-size: 0.45em;
    font-weight: ${tokens.typography.fontWeight.medium};
    letter-spacing: 0;
    margin-left: 0.08em;
    color: ${tokens.colors.onSurfaceVariant};
  }
`;

const Facts = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 0.875rem;
  font-size: ${tokens.typography.fontSize.md};
  font-variant-numeric: tabular-nums;
  color: ${tokens.colors.onSurfaceVariant};
`;

const Hint = styled.p`
  margin-top: 1.75rem;
  font-size: ${tokens.typography.fontSize.md};
  color: ${tokens.colors.onSurface};
  line-height: 1.5;
`;

const Extra = styled.div`
  margin-top: 1.5rem;
`;

const ActionRow = styled.div`
  display: flex;
  gap: 0.625rem;
  margin-top: 1.75rem;
`;

const ActionBtn = styled.button<{ $variant?: "danger" | "primary" }>`
  flex: 0 1 auto;
  min-width: 8.5rem;
  min-height: 48px;
  white-space: nowrap;
  padding: 0 1rem;
  border-radius: ${tokens.borderRadius.lg};
  font-size: ${tokens.typography.fontSize.md};
  font-weight: ${tokens.typography.fontWeight.semibold};
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  transition: all ${tokens.transitions.fast};

  ${({ $variant }) =>
		$variant === "danger"
			? `
    background: transparent;
    border: none;
    color: ${tokens.colors.onSurfaceVariant};
    &:hover { color: ${tokens.colors.error}; background: ${alpha(tokens.colors.error, "14")}; }
  `
			: $variant === "primary"
				? `
    background: ${tokens.colors.primary};
    border: none;
    color: ${tokens.colors.onPrimaryFixed};
  `
				: `
    background: ${tokens.colors.surfaceContainerHighest};
    border: none;
    color: ${tokens.colors.onSurface};
    &:hover { background: ${tokens.colors.surfaceBright}; }
  `}

  &:active { transform: scale(0.98); }
`;

const TITLES = {
	idle: "Not downloading",
	downloading: "Downloading",
	verifying: "Checking the file",
	paused: "Paused",
	failed: "Download failed",
	finished: "Ready",
} as const;

export function DownloadingPage() {
	const navigate = useNavigate();
	const location = useLocation();
	const { showConfirm } = useConfirm();
	const { activeModelId, loadModel } = useAppContext();
	const stateModel = (location.state as { model?: ModelInfo } | null)?.model;
	const idFromQuery = new URLSearchParams(location.search).get("id");
	const { model, lookupFailed } = useCatalogModel(stateModel, idFromQuery);
	const { downloads, startDownload, pauseDownload, resumeDownload, cancelDownload, removeDownload } =
		useDownloads();

	const dl = model ? downloads[model.id] : undefined;
	const [opening, setOpening] = useState(false);
	const finishedHandled = useRef(false);
	const handoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const mounted = useRef(true);

	// Leaving the page cancels the hand-off: it must not pull the user back
	// from wherever they went.
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			if (handoffTimer.current) clearTimeout(handoffTimer.current);
		};
	}, []);

	// When the download finishes: on a first install (nothing loaded yet)
	// load the model and go straight to chat; otherwise show it in My Models
	// without switching away from the model the user is already using.
	useEffect(() => {
		if (dl?.status !== "finished" || !model || finishedHandled.current) return;
		finishedHandled.current = true;
		vibrate([10, 50, 10]);
		const modelId = model.id;
		const target = handoffTarget(activeModelId);
		// Not cleared when this effect re-runs on purpose: `finishedHandled`
		// guarantees it is scheduled once, and it has to survive the state
		// updates it causes. Only leaving the page cancels it (above).
		handoffTimer.current = setTimeout(async () => {
			handoffTimer.current = null;
			removeDownload(modelId);
			if (target === "models") {
				navigate("/models");
				return;
			}
			setOpening(true);
			try {
				await loadModel(modelId);
				if (mounted.current) navigate("/chat", { state: { freshChat: true } });
			} catch {
				if (mounted.current) navigate("/models");
			}
		}, HANDOFF_DELAY_MS);
	}, [dl?.status, model, activeModelId, loadModel, navigate, removeDownload]);

	if (!model) {
		if (!idFromQuery || lookupFailed) return <Navigate to="/store" replace />;
		return (
			<AppLayout title="Download" back="/store">
				<Page aria-busy="true" />
			</AppLayout>
		);
	}

	if (opening) {
		return <LoadingOverlay title="Waking it up" subtitle="Your first chat opens in a moment." />;
	}

	const status = dl?.status ?? "idle";
	const totalBytes = dl?.totalBytes || model.size_bytes;
	const downloaded = dl?.downloadedBytes ?? 0;
	const speed = dl?.speedBps ?? 0;
	const pct = totalBytes > 0 ? Math.min(100, (downloaded / totalBytes) * 100) : 0;

	const handleCancel = async () => {
		const failed = status === "failed";
		const ok = await showConfirm({
			title: failed ? "Discard download" : "Cancel download",
			message: failed
				? `Delete what was downloaded of ${model.name}? You can download it again from the store.`
				: downloaded > 0
					? `Stop downloading ${model.name} and delete the ${formatBytes(downloaded)} downloaded so far? To keep your progress, pause instead.`
					: `Stop downloading ${model.name}?`,
			confirmLabel: failed ? "Discard" : "Cancel download",
			cancelLabel: "Keep it",
			danger: true,
		});
		if (!ok) return;
		cancelDownload(model.id);
		navigate("/store");
	};

	return (
		<AppLayout title="Download" back="/store">
			<Page>
				<Title aria-live="polite">
					{status === "downloading" ? `Downloading ${model.name}` : TITLES[status]}
				</Title>
				<Percent $quiet={status === "paused" || status === "failed" || status === "idle"}>
					{Math.floor(pct)}
					<small>%</small>
				</Percent>

				<ProgressBar value={pct} label={`${model.name} download`} failed={status === "failed"} />
				<Facts>
					<span>
						{formatBytes(downloaded)} of {formatBytes(totalBytes)}
					</span>
					{status === "downloading" && speed > 0 && (
						<span>{formatEta(totalBytes - downloaded, speed)} left</span>
					)}
				</Facts>

				<Hint role={dl?.error ? "alert" : undefined}>
					{(status === "failed" || status === "paused") && dl?.error
						? dl.blockedByWifi
							? `${dl.error} It starts by itself on WiFi.`
							: dl.error
						: status === "downloading"
							? canDownloadInBackground()
								? "You can switch apps or lock the screen."
								: isMobile()
									? "Keep Neurix open. If it stops, it picks up where it left off."
									: "You can keep using Neurix meanwhile."
							: status === "paused"
								? "Your progress is saved."
								: status === "verifying"
									? "Almost there."
									: status === "finished"
										? activeModelId
											? "Opening My Models…"
											: "Opening your first chat…"
										: "This model isn't downloading right now."}
				</Hint>

				{status === "idle" && (
					<ActionRow>
						<ActionBtn type="button" $variant="primary" onClick={() => startDownload(model)}>
							<Icon name="download" size={16} />
							Start download
						</ActionBtn>
						<ActionBtn type="button" onClick={() => navigate("/store")}>
							Back to Store
						</ActionBtn>
					</ActionRow>
				)}

				{status === "downloading" && (
					<ActionRow>
						<ActionBtn type="button" onClick={() => pauseDownload(model.id)}>
							<Icon name="pause" size={16} />
							Pause
						</ActionBtn>
						<ActionBtn type="button" $variant="danger" onClick={handleCancel}>
							Cancel
						</ActionBtn>
					</ActionRow>
				)}

				{(status === "paused" || status === "failed") && (
					<ActionRow>
						{dl?.blockedByWifi && (
							<ActionBtn
								type="button"
								$variant="primary"
								onClick={() => resumeDownload(model, { allowMobileData: true })}
							>
								<Icon name="download" size={16} />
								Download anyway
							</ActionBtn>
						)}
						{!dl?.blockedByWifi && (
							<ActionBtn type="button" $variant="primary" onClick={() => resumeDownload(model)}>
								<Icon name={status === "failed" ? "refresh" : "play_arrow"} size={18} />
								{status === "failed" ? "Try again" : "Resume"}
							</ActionBtn>
						)}
						<ActionBtn type="button" $variant="danger" onClick={handleCancel}>
							Cancel
						</ActionBtn>
					</ActionRow>
				)}

				<Extra>
					<DetailsList
						title="File details"
						rows={[
							["File", model.hf_filename],
							["From", model.hf_repo],
							["Compression", model.quantization],
							["Speed", status === "downloading" ? formatSpeed(speed) : "–"],
							["Safety check", status === "finished" ? "SHA-256 matched" : "SHA-256, before first use"],
						]}
					/>
				</Extra>
			</Page>
		</AppLayout>
	);
}
