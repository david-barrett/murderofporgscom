import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import sadPorg from "../assets/sad_porg.png";

/** The sad porg page, for when there is nothing to show. */
export function ErrorCard({
	title,
	children,
	links,
}: {
	title: string;
	children: ReactNode;
	links: Array<{ to: string; label: string }>;
}) {
	return (
		<section className="content-card page-card not-found">
			<h2 className="page-title">{title}</h2>
			<img className="not-found__illustration" src={sadPorg} alt="Sad porg" />
			<p className="not-found__path">{children}</p>
			<p className="not-found__links">
				{links.map(({ to, label }, i) => (
					<span key={to}>
						{i > 0 && " · "}
						<Link to={to}>{label}</Link>
					</span>
				))}
			</p>
		</section>
	);
}
