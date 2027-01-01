import { useLocation } from "react-router-dom";
import { ErrorCard } from "../components/ErrorCard";
import { Seo } from "../components/Seo";
import {
	NOT_FOUND_METRICS_SLUG,
	SilentPageView,
} from "../components/SilentPageView";
import { SITE_NAME } from "../lib/site";

export function NotFoundPage() {
	const { pathname } = useLocation();

	return (
		<>
			<SilentPageView slug={NOT_FOUND_METRICS_SLUG} />
			<Seo
				title="Page not found"
				description={`That URL is not part of the ${SITE_NAME} site.`}
				path={pathname}
				noIndex
			/>
			<ErrorCard
				title="Page not found"
				links={[
					{ to: "/", label: "Home" },
					{ to: "/blog", label: "Blog" },
					{ to: "/links", label: "Links" },
				]}
			>
				Nothing matches <code>{pathname}</code>.
			</ErrorCard>
		</>
	);
}
