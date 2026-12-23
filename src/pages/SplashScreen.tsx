import { BootScreen } from "@/components/ui/BootScreen";
import { NeurixLogo } from "@/components/ui/NeurixLogo";
import { useAppContext } from "@/context/AppContext";
import { modelService, notificationService, settingsService } from "@/services";
import { tokens } from "@/theme/tokens";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import styled, { keyframes } from "styled-components";

/* ── Welcome: one sentence, one button ── */

const rise = keyframes`
	from { opacity: 0; transform: translateY(14px); }
	to { opacity: 1; transform: none; }
`;

const Container = styled.div`
	position: relative;
	height: 100vh;
	height: 100dvh;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	overflow-y: auto;
	background: ${tokens.surfaces.page};
	/* A little above the middle, where the eye rests. */
	padding: calc(env(safe-area-inset-top, 0px) + 1.5rem) 0 calc(env(safe-area-inset-bottom, 0px) + 12vh);
`;

const Copy = styled.main`
	flex-shrink: 0;
	display: flex;
	flex-direction: column;
	align-items: center;
	width: 100%;
	padding: 0 1.5rem;
	text-align: center;

	> * { animation: ${rise} 0.6s ${tokens.animation.easing.enter} both; }
	> :nth-child(2) { animation-delay: 0.06s; }
	> :nth-child(3) { animation-delay: 0.12s; }
	> :nth-child(4) { animation-delay: 0.18s; }
`;

const Headline = styled.h1`
	margin-top: clamp(1.25rem, 3.5vh, 2rem);
	font-family: ${tokens.typography.fontFamily.headline};
	font-size: clamp(1.75rem, 8.7vw, 4.25rem);
	font-weight: ${tokens.typography.fontWeight.bold};
	line-height: 1.05;
	letter-spacing: -0.04em;
	color: ${tokens.colors.onSurface};

	/* Break between the sentences, never inside one. */
	span { display: inline-block; }
`;

const Subtitle = styled.p`
	margin-top: 0.875rem;
	font-size: ${tokens.typography.fontSize.lg};
	color: ${tokens.colors.onSurfaceVariant};
`;

const Start = styled.button`
	margin-top: clamp(1.5rem, 4vh, 2.25rem);
	min-height: 52px;
	min-width: min(18rem, 100%);
	padding: 0 2rem;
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
	&:focus-visible { outline: 2px solid ${tokens.colors.onSurface}; outline-offset: 3px; }
`;

/* ── Component ── */

export function SplashScreen() {
	const navigate = useNavigate();
	const { loadModel } = useAppContext();
	const [ready, setReady] = useState(false);

	useEffect(() => {
		let cancelled = false;

		(async () => {
			try {
				const [models, settings] = await Promise.all([
					modelService.getDownloadedModels(),
					settingsService.getSettings(),
					notificationService.init(),
				]);
				if (cancelled) return;

				if (models.length > 0) {
					const target = models.find((m) => m.id === settings.last_model_id) ?? models[0];
					void loadModel(target.id).catch(() => {});
					navigate("/chat", { replace: true });
					return;
				}

				// No model yet. Someone who already saw the walkthrough goes
				// straight to the store instead of sitting through it again.
				if (settings.onboarding_done) {
					navigate("/store", { replace: true });
					return;
				}
			} catch {
				// First launch or a backend error: fall through to the welcome screen.
			}

			if (!cancelled) setReady(true);
		})();

		return () => {
			cancelled = true;
		};
	}, [navigate, loadModel]);

	if (!ready) return <BootScreen />;

	return (
		<Container data-testid="splash-screen" data-tauri-drag-region>
			<Copy>
				<NeurixLogo size={56} />
				<Headline>
					<span>Your own AI.</span> <span>No internet needed.</span>
				</Headline>
				<Subtitle>Free and private.</Subtitle>
				<Start type="button" onClick={() => navigate("/onboarding")} data-testid="get-started-button">
					Get started
				</Start>
			</Copy>
		</Container>
	);
}
