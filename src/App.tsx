import { CommandPalette } from "@/components/CommandPalette";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { ToastProvider } from "@/components/ui/Toast";
import { AppProvider } from "@/context/AppContext";
import { CharacterProvider } from "@/context/CharacterContext";
import { DownloadProvider } from "@/context/DownloadContext";
import { TitleBar } from "@/components/layout/TitleBar";
import { BootScreen } from "@/components/ui/BootScreen";
import { SplashScreen } from "@/pages/SplashScreen";
import { GlobalStyles, theme } from "@/theme";
import { Suspense, lazy, useEffect } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ThemeProvider } from "styled-components";

/* Every page is its own chunk. `loaders` is kept so they can all be fetched
   ahead of time, once the first screen is up. */
const loaders = {
	OnboardingScreen: () => import("@/pages/OnboardingScreen").then((m) => ({ default: m.OnboardingScreen })),
	ModelStorePage: () => import("@/pages/ModelStorePage").then((m) => ({ default: m.ModelStorePage })),
	AddModelPage: () => import("@/pages/AddModelPage").then((m) => ({ default: m.AddModelPage })),
	ModelDetailPage: () => import("@/pages/ModelDetailPage").then((m) => ({ default: m.ModelDetailPage })),
	DownloadingPage: () => import("@/pages/DownloadingPage").then((m) => ({ default: m.DownloadingPage })),
	MyModelsPage: () => import("@/pages/MyModelsPage").then((m) => ({ default: m.MyModelsPage })),
	ChatPage: () => import("@/pages/ChatPage").then((m) => ({ default: m.ChatPage })),
	ChatHistoryPage: () => import("@/pages/ChatHistoryPage").then((m) => ({ default: m.ChatHistoryPage })),
	SettingsPage: () => import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
	ConnectorsPage: () => import("@/pages/ConnectorsPage").then((m) => ({ default: m.ConnectorsPage })),
	FriendEditPage: () => import("@/pages/FriendEditPage").then((m) => ({ default: m.FriendEditPage })),
	CharacterEditPage: () => import("@/pages/CharacterEditPage").then((m) => ({ default: m.CharacterEditPage })),
};

const OnboardingScreen = lazy(loaders.OnboardingScreen);
const ModelStorePage = lazy(loaders.ModelStorePage);
const AddModelPage = lazy(loaders.AddModelPage);
const ModelDetailPage = lazy(loaders.ModelDetailPage);
const DownloadingPage = lazy(loaders.DownloadingPage);
const MyModelsPage = lazy(loaders.MyModelsPage);
const ChatPage = lazy(loaders.ChatPage);
const ChatHistoryPage = lazy(loaders.ChatHistoryPage);
const SettingsPage = lazy(loaders.SettingsPage);
const ConnectorsPage = lazy(loaders.ConnectorsPage);
const FriendEditPage = lazy(loaders.FriendEditPage);
const CharacterEditPage = lazy(loaders.CharacterEditPage);

/** Fetches the remaining pages while nothing else is going on, one at a time, so each opens at once. */
async function loadPagesAhead() {
	for (const load of Object.values(loaders)) {
		await load().catch(() => {});
		await new Promise((r) => setTimeout(r, 60));
	}
}

/**
 * The chat page starts over on every navigation to it, so "New chat" and a
 * chat picked from the sidebar open even while a chat is already showing.
 */
function ChatRoute() {
	const location = useLocation();
	return <ChatPage key={location.key} />;
}

function App() {
	useEffect(() => {
		const timer = setTimeout(loadPagesAhead, 800);
		return () => clearTimeout(timer);
	}, []);

	return (
		<>
		{/* Outside the error boundary: the window must stay movable and closable. */}
		<TitleBar />
		<ErrorBoundary>
		<ThemeProvider theme={theme}>
			<GlobalStyles />
			<AppProvider>
				<CharacterProvider>
				<ToastProvider>
				<DownloadProvider>
				<ConfirmProvider>
				<HashRouter>
					<CommandPalette />
					<div className="app-container">
						<Suspense fallback={<BootScreen />}>
							<Routes>
								<Route path="/" element={<SplashScreen />} />
								<Route path="/onboarding" element={<OnboardingScreen />} />
								<Route path="/store" element={<ModelStorePage />} />
								<Route path="/store/model" element={<ModelDetailPage />} />
								<Route path="/store/add" element={<AddModelPage />} />
								<Route path="/downloading" element={<DownloadingPage />} />
								<Route path="/models" element={<MyModelsPage />} />
								<Route path="/chat" element={<ChatRoute />} />
								<Route path="/chat/history" element={<ChatHistoryPage />} />
								<Route path="/settings/:section?" element={<SettingsPage />} />
								<Route path="/about" element={<Navigate to="/settings/about" replace />} />
								<Route path="/connectors" element={<ConnectorsPage />} />
								<Route path="/character/new" element={<CharacterEditPage />} />
								<Route path="/character/edit" element={<CharacterEditPage />} />
								<Route path="/friend/new" element={<FriendEditPage />} />
								<Route path="/friend/edit" element={<FriendEditPage />} />
								<Route path="*" element={<Navigate to="/" replace />} />
							</Routes>
						</Suspense>
					</div>
				</HashRouter>
				</ConfirmProvider>
				</DownloadProvider>
				</ToastProvider>
				</CharacterProvider>
			</AppProvider>
		</ThemeProvider>
		</ErrorBoundary>
		</>
	);
}

export default App;
