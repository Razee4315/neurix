import { Icon } from "@/components/ui/Icon";
import { ModelMeters } from "@/components/ui/Meter";
import { useAppContext } from "@/context/AppContext";
import { modelService, settingsService } from "@/services";
import type { ModelInfo } from "@/services/types";
import { tokens } from "@/theme/tokens";
import { modelFit, nominalRamGb, recommendModel } from "@/utils/modelFit";
import { vibrate } from "@/utils/platform";
import { useModelDownload } from "@/utils/useModelDownload";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import styled, { keyframes } from "styled-components";

/* First run is one decision: which model to download. Neurix can make that
   decision from the device's memory, so this screen proposes a model, offers
   three uses to choose from, and gives one Download button. */

type UseCase = "everyday" | "coding" | "companions";

const USE_CASES: { id: UseCase; label: string }[] = [
	{ id: "everyday", label: "Everyday" },
	{ id: "coding", label: "Coding" },
	{ id: "companions", label: "Conversation" },
];

/** The first sentence of a model's description: enough to choose by. */
const inShort = (text: string) => text.split(/(?<=\.)\s/)[0];

function pickForUseCase(
	catalog: ModelInfo[],
	deviceMemory: number | null,
	useCase: UseCase,
): ModelInfo | null {
	const base = recommendModel(catalog, deviceMemory);
	if (!base || useCase === "everyday") return base;

	const ram = nominalRamGb(deviceMemory) ?? 8;
	const fitting = catalog.filter(
		(m) => !m.legacy && m.tag !== "Added" && m.min_ram_gb <= ram,
	);
	if (fitting.length === 0) return base;

	if (useCase === "coding") {
		const coder =
			fitting.find((m) => m.id === "qwen-3.5-4b") ??
			fitting.find((m) => m.id === "lfm-2.5-2.6b") ??
			fitting.find((m) =>
				m.best_for.some((b) => /code|reasoning|maths|logic/i.test(b)),
			);
		return coder ?? base;
	}

	const companion =
		fitting.find((m) => m.id === "gemma-4-e2b") ??
		fitting.find((m) => m.id === "qwen-3.5-2b") ??
		fitting.find((m) =>
			m.best_for.some((b) => /natural writing|creative|everyday chat/i.test(b)),
		);
	return companion ?? base;
}

const rise = keyframes`
	from { opacity: 0; transform: translateY(12px); }
	to { opacity: 1; transform: none; }
`;

const Container = styled.div`
	height: 100vh;
	height: 100dvh;
	overflow-y: auto;
	display: grid;
	align-content: center;
	justify-items: center;
	align-items: center;
	background: ${tokens.surfaces.page};
	color: ${tokens.colors.onSurface};
	padding: calc(env(safe-area-inset-top, 0px) + 3.25rem) 1.5rem calc(env(safe-area-inset-bottom, 0px) + 1.5rem);
`;

const Back = styled.button`
	position: fixed;
	z-index: 1;
	top: calc(env(safe-area-inset-top, 0px) + 0.5rem);
	left: calc(0.5rem + var(--window-inset-left, 0px));
	width: 44px;
	height: 44px;
	display: grid;
	place-items: center;
	border: none;
	border-radius: ${tokens.borderRadius.lg};
	background: transparent;
	color: ${tokens.colors.onSurfaceVariant};
	cursor: pointer;

	&:hover { background: ${tokens.colors.surfaceContainerHigh}; color: ${tokens.colors.onSurface}; }
`;

const Main = styled.main`
	width: 100%;
	max-width: 27rem;
	animation: ${rise} 0.6s ${tokens.animation.easing.enter} 0.06s both;
`;

const Title = styled.h1`
	font-family: ${tokens.typography.fontFamily.headline};
	font-size: clamp(2rem, 8vw, 2.75rem);
	font-weight: ${tokens.typography.fontWeight.bold};
	line-height: 1.08;
	letter-spacing: -0.03em;
`;

const Lead = styled.p`
	margin-top: 0.625rem;
	font-size: ${tokens.typography.fontSize.lg};
	color: ${tokens.colors.onSurfaceVariant};
`;

const Choices = styled.div`
	display: grid;
	grid-template-columns: repeat(3, 1fr);
	gap: 0.25rem;
	margin-top: 2rem;
	padding: 0.25rem;
	border-radius: ${tokens.borderRadius.xl};
	background: ${tokens.colors.surfaceContainerLow};
`;

const Choice = styled.button<{ $active: boolean }>`
	min-height: 44px;
	padding: 0 0.25rem;
	border: none;
	border-radius: ${tokens.borderRadius.lg};
	background: ${({ $active }) => ($active ? tokens.colors.surfaceContainerHighest : "transparent")};
	color: ${({ $active }) => ($active ? tokens.colors.onSurface : tokens.colors.onSurfaceVariant)};
	font-size: ${tokens.typography.fontSize.base};
	font-weight: ${tokens.typography.fontWeight.semibold};
	cursor: pointer;
	transition: background ${tokens.transitions.fast}, color ${tokens.transitions.fast};

	&:hover { color: ${tokens.colors.onSurface}; }
`;

/* A fixed height: choosing another use must not move the button below. */
const Offer = styled.section`
	display: flex;
	flex-direction: column;
	min-height: 11.5rem;
	margin-top: 1.5rem;
`;

const OfferHead = styled.div`
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 1rem;
`;

const ModelName = styled.h2`
	font-family: ${tokens.typography.fontFamily.headline};
	font-size: ${tokens.typography.fontSize["2xl"]};
	font-weight: ${tokens.typography.fontWeight.bold};
	letter-spacing: -0.02em;
`;

const ModelSize = styled.span`
	flex-shrink: 0;
	font-size: ${tokens.typography.fontSize.md};
	font-variant-numeric: tabular-nums;
	color: ${tokens.colors.onSurfaceVariant};
`;

const ModelText = styled.p`
	margin-top: 0.5rem;
	font-size: ${tokens.typography.fontSize.md};
	line-height: 1.5;
	color: ${tokens.colors.onSurfaceVariant};
`;

const Meters = styled.div`
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem 1.5rem;
	margin-top: 1rem;
`;

const Fit = styled.p<{ $warn: boolean }>`
	display: flex;
	align-items: center;
	gap: 0.375rem;
	margin-top: 1rem;
	font-size: ${tokens.typography.fontSize.base};
	font-weight: ${tokens.typography.fontWeight.medium};
	color: ${({ $warn }) => ($warn ? tokens.colors.error : tokens.colors.onSurface)};

	svg { color: ${({ $warn }) => ($warn ? tokens.colors.error : tokens.colors.primary)}; }
`;

const Primary = styled.button`
	margin-top: 1.25rem;
	width: 100%;
	min-height: 54px;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 0.5rem;
	border: none;
	border-radius: ${tokens.borderRadius.lg};
	background: ${tokens.colors.primary};
	color: ${tokens.colors.onPrimaryFixed};
	font-size: ${tokens.typography.fontSize.lg};
	font-weight: ${tokens.typography.fontWeight.semibold};
	cursor: pointer;
	transition: transform ${tokens.transitions.fast}, filter ${tokens.transitions.fast};

	&:hover { filter: brightness(1.06); }
	&:active { transform: scale(0.98); }
	&:disabled { opacity: 0.5; cursor: default; filter: none; transform: none; }
	&:focus-visible { outline: 2px solid ${tokens.colors.onSurface}; outline-offset: 3px; }
`;

const Secondary = styled.button`
	margin-top: 0.375rem;
	width: 100%;
	min-height: 46px;
	border: none;
	background: none;
	color: ${tokens.colors.onSurfaceVariant};
	font-size: ${tokens.typography.fontSize.md};
	font-weight: ${tokens.typography.fontWeight.medium};
	cursor: pointer;

	&:hover { color: ${tokens.colors.onSurface}; }
`;

type CatalogState =
	| { kind: "loading" }
	| { kind: "ready"; catalog: ModelInfo[]; deviceMemory: number | null }
	| { kind: "error" };

export function OnboardingScreen() {
	const navigate = useNavigate();
	const { updateSettings } = useAppContext();
	const download = useModelDownload();
	const [catalogState, setCatalogState] = useState<CatalogState>({
		kind: "loading",
	});
	const [useCase, setUseCase] = useState<UseCase>("everyday");
	const [starting, setStarting] = useState(false);

	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				const [catalog, memory] = await Promise.all([
					modelService.getCatalog(),
					settingsService
						.getDeviceInfo()
						.then((info) => info.total_memory_bytes)
						.catch(() => null),
				]);
				if (cancelled) return;
				setCatalogState({ kind: "ready", catalog, deviceMemory: memory });
			} catch {
				if (!cancelled) setCatalogState({ kind: "error" });
			}
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	const deviceMemory =
		catalogState.kind === "ready" ? catalogState.deviceMemory : null;
	const model = useMemo(
		() =>
			catalogState.kind === "ready"
				? pickForUseCase(catalogState.catalog, catalogState.deviceMemory, useCase)
				: null,
		[catalogState, useCase],
	);

	// Either way out ends first-run setup: it is not shown again.
	const done = () => updateSettings({ onboarding_done: true }).catch(() => {});

	const browse = () => {
		vibrate(5);
		done();
		navigate("/store");
	};

	const start = async () => {
		if (!model || starting) return;
		setStarting(true);
		try {
			if (await download(model, deviceMemory)) done();
		} finally {
			setStarting(false);
		}
	};

	const fit = model ? modelFit(model, deviceMemory) : "unknown";
	return (
		<Container data-testid="onboarding-screen" data-tauri-drag-region>
			<Back type="button" aria-label="Back" onClick={() => navigate("/")}>
				<Icon name="arrow_back" size={22} />
			</Back>
			<Main>
				<Title>Pick your AI</Title>
				<Lead>Download it once. Use it offline, forever.</Lead>

				<Choices role="group" aria-label="What will you use it for?">
					{USE_CASES.map((option) => (
						<Choice
							key={option.id}
							type="button"
							$active={useCase === option.id}
							aria-pressed={useCase === option.id}
							onClick={() => setUseCase(option.id)}
						>
							{option.label}
						</Choice>
					))}
				</Choices>

				<Offer aria-live="polite" aria-busy={catalogState.kind === "loading"}>
					{model ? (
						<>
							<OfferHead>
								<ModelName>{model.name}</ModelName>
								<ModelSize>{model.size_label}</ModelSize>
							</OfferHead>
							<ModelText>{inShort(model.description)}</ModelText>
							<Meters>
								<ModelMeters quality={model.quality} speed={model.speed} />
							</Meters>
							<Fit $warn={fit === "tight" || fit === "too_big"}>
								<Icon name={fit === "tight" || fit === "too_big" ? "info" : "check_circle"} size={16} />
								{fit === "good"
									? "Runs well on this device"
									: fit === "unknown"
										? `Needs ${model.min_ram_gb} GB of memory`
										: "May be slow on this device"}
							</Fit>
						</>
					) : (
						<ModelText>
							{catalogState.kind === "error"
								? "The list could not be loaded. You can still pick one from the store."
								: "Finding the best one for this device…"}
						</ModelText>
					)}
				</Offer>

				<Primary type="button" onClick={start} disabled={!model || starting}>
					<Icon name="download" size={20} />
					Download
				</Primary>
				<Secondary type="button" onClick={browse}>
					See all models
				</Secondary>
			</Main>
		</Container>
	);
}
