import { BrowserRouter, Route, Routes } from "react-router-dom";
import { SiteLayout } from "./layout/SiteLayout";
import { BlogIndexPage } from "./pages/BlogIndexPage";
import { BlogPostPage } from "./pages/BlogPostPage";
import { BlogTagPage } from "./pages/BlogTagPage";
import { DebugStatsPage } from "./pages/DebugStatsPage";
import { HomePage } from "./pages/HomePage";
import { LinksPage } from "./pages/LinksPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { AssetsPage } from "./pages/AssetsPage";
import DeckGrader from "./pages/DeckGrader";
import SharedDeckPage from "./pages/SharedDeckPage";
import SynergyFinderPage from "./pages/SynergyFinderPage";
import WrappedPage from "./pages/WrappedPage";

import "./App.css";

export default function App() {
	return (
		<BrowserRouter>
			<Routes>
				<Route element={<SiteLayout />}>
					<Route index element={<HomePage />} />
					<Route path="links" element={<LinksPage />} />
					<Route path="deckgrader" element={<DeckGrader />} />
					<Route path="deckguide" element={<DeckGrader />} />
					<Route path="deck" element={<SharedDeckPage />} />
					<Route path="synergy" element={<SynergyFinderPage />} />
					<Route path="wrapped" element={<WrappedPage />} />
					<Route path="blog" element={<BlogIndexPage />} />
					<Route path="blog/tag/:tagSlug" element={<BlogTagPage />} />
					<Route path="blog/:slug" element={<BlogPostPage />} />
					<Route path="debug/stats" element={<DebugStatsPage />} />
					<Route path="assets" element={<AssetsPage />} />
					<Route path="*" element={<NotFoundPage />} />
				</Route>
			</Routes>
		</BrowserRouter>
	);
}
