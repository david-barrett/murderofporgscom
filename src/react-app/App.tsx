import { lazy } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { SiteLayout } from "./layout/SiteLayout";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";

import "./App.css";

// Loaded on demand, so the card database only downloads with the pages that use it.
const BlogIndexPage = lazy(() =>
	import("./pages/BlogIndexPage").then((m) => ({ default: m.BlogIndexPage })),
);
const BlogPostPage = lazy(() =>
	import("./pages/BlogPostPage").then((m) => ({ default: m.BlogPostPage })),
);
const BlogTagPage = lazy(() =>
	import("./pages/BlogTagPage").then((m) => ({ default: m.BlogTagPage })),
);
const DebugStatsPage = lazy(() =>
	import("./pages/DebugStatsPage").then((m) => ({ default: m.DebugStatsPage })),
);
const LinksPage = lazy(() =>
	import("./pages/LinksPage").then((m) => ({ default: m.LinksPage })),
);
const AssetsPage = lazy(() =>
	import("./pages/AssetsPage").then((m) => ({ default: m.AssetsPage })),
);
const DeckGrader = lazy(() => import("./pages/DeckGrader"));
const SharedDeckPage = lazy(() => import("./pages/SharedDeckPage"));
const SynergyFinderPage = lazy(() => import("./pages/SynergyFinderPage"));
const WrappedPage = lazy(() => import("./pages/WrappedPage"));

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
