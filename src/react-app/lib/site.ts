export { DEFAULT_DESCRIPTION, SITE_NAME } from "../../lib/siteText";

/** When false, view totals are still recorded in D1 but not shown in the UI. */
export const SHOW_PUBLIC_VIEW_COUNTS = false;

export function getSiteOrigin(): string {
	const fromEnv = import.meta.env.VITE_SITE_URL?.trim().replace(/\/$/, "");
	if (fromEnv) {
		return fromEnv;
	}
	if (typeof window !== "undefined" && window.location?.origin) {
		return window.location.origin;
	}
	return "https://murderofporgs.com";
}
