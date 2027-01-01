import { Suspense, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useOutlet } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import mopLogo from "../assets/mop_logo.jpeg";

function navClass({ isActive }: { isActive: boolean }) {
	return isActive ? "site-nav__link site-nav__link--active" : "site-nav__link";
}

const TOOL_ROUTES = [
	{ to: "/deckgrader", label: "Deck Grader" },
	{ to: "/synergy", label: "Leader Synergy" },
	{ to: "/wrapped", label: "Karabast Wrapped" },
];

export function SiteLayout() {
	const outlet = useOutlet();
	const location = useLocation();
	const [toolsOpen, setToolsOpen] = useState(false);
	const dropdownRef = useRef<HTMLDivElement>(null);

	const isToolActive =
		location.pathname.startsWith("/deckgrader") ||
		location.pathname.startsWith("/deckguide") ||
		location.pathname.startsWith("/synergy") ||
		location.pathname.startsWith("/wrapped");

	useEffect(() => {
		const handleOutside = (e: MouseEvent) => {
			if (
				dropdownRef.current &&
				!dropdownRef.current.contains(e.target as Node)
			) {
				setToolsOpen(false);
			}
		};
		const handleEsc = (e: KeyboardEvent) => {
			if (e.key === "Escape") setToolsOpen(false);
		};
		document.addEventListener("mousedown", handleOutside);
		document.addEventListener("keydown", handleEsc);
		return () => {
			document.removeEventListener("mousedown", handleOutside);
			document.removeEventListener("keydown", handleEsc);
		};
	}, []);

	return (
		<div className="app-layout">
			<header className="site-header">
				<div className="site-header__inner">
					<div className="site-header__leading">
						<Link to="/" className="site-header__brand">
							<img
								src={mopLogo}
								className="site-header__logo"
								alt="Murder of Porgs"
							/>
							<div className="site-header__titles">
								<h1 className="site-header__title">Murder of Porgs</h1>
								<h2 className="site-header__subtitle">A SWU Team</h2>
							</div>
						</Link>
					</div>
					<nav className="site-nav" aria-label="Site">
						<NavLink to="/blog" className={navClass}>
							Blog
						</NavLink>
						<NavLink to="/links" className={navClass}>
							Links
						</NavLink>
						<div className="relative" ref={dropdownRef}>
							<button
								type="button"
								onClick={() => setToolsOpen((open) => !open)}
								aria-expanded={toolsOpen}
								aria-haspopup="menu"
								className={`inline-flex items-center gap-1 cursor-pointer bg-transparent border-0 p-0 ${
									isToolActive
										? "site-nav__link site-nav__link--active"
										: "site-nav__link"
								}`}
							>
								Tools
								<ChevronDown
									size={14}
									className={`transition-transform ${toolsOpen ? "rotate-180" : ""}`}
								/>
							</button>
							{toolsOpen && (
								<div
									role="menu"
									className="absolute right-0 mt-2 w-44 rounded-xl bg-slate-900 border border-slate-700/80 shadow-xl py-1.5 z-50"
								>
									{TOOL_ROUTES.map((item) => (
										<NavLink
											key={item.to}
											to={item.to}
											role="menuitem"
											onClick={() => setToolsOpen(false)}
											className={({ isActive }) =>
												`block px-3.5 py-2 text-xs font-medium transition ${
													isActive
														? "bg-cyan-950/80 text-cyan-300 font-semibold"
														: "text-slate-200 hover:bg-slate-800/80 hover:text-white"
												}`
											}
										>
											{item.label}
										</NavLink>
									))}
								</div>
							)}
						</div>
					</nav>
				</div>
			</header>
			<main className="main-content">
				{outlet ? (
					<div className="route-outlet">
						<Suspense
							fallback={
								<p className="py-16 text-center text-xs text-slate-400" role="status">
									Loading...
								</p>
							}
						>
							{outlet}
						</Suspense>
					</div>
				) : null}
			</main>
		</div>
	);
}
