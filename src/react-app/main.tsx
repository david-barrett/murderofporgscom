import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HelmetProvider } from "react-helmet-async";
import favicon from "./assets/mop_favicon.jpeg";
import "./index.css";
import App from "./App.tsx";

const icon = document.createElement("link");
icon.rel = "icon";
icon.type = "image/jpeg";
icon.href = favicon;
document.head.appendChild(icon);

// After a deploy, a tab that is still open asks for page files that no longer exist.
// Reload once to pick up the new version.
window.addEventListener("vite:preloadError", (event) => {
	const key = "chunk_reload_at";
	const last = Number(sessionStorage.getItem(key)) || 0;
	if (Date.now() - last < 60_000) {
		return;
	}
	sessionStorage.setItem(key, String(Date.now()));
	event.preventDefault();
	window.location.reload();
});

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<HelmetProvider>
			<App />
		</HelmetProvider>
	</StrictMode>,
);
