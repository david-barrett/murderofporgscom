import { PageViewMetrics } from "../components/PageViewMetrics";
import { Seo } from "../components/Seo";

import mopLogo from "../assets/mop_logo.jpeg";
import mopLogoAlt from "../../../content/blog/assets/mop_alt_logo.jpeg"
import creatureCard from "../assets/creature/creature-card.jpeg"
import creatureArt from "../assets/creature/creature-art.jpg"

export function AssetsPage() {
	return (
		<>
			<Seo
				title="Assets"
				description="."
				path="/Assets"
			/>Assets for Murder of Porgs
			<section
				className="content-card links-card page-card"
				aria-labelledby="links-card-heading"
			>
			<h3 id="links-card-heading" className="links-card__title">
				Assets
			</h3>
			
			<div>
				Logo
				<img src={mopLogo} />
			</div>
			
			<div>
				Alt Logo
				<img src={mopLogoAlt} />
			</div>

			<div>
				Mop Creature Card
				<img src={creatureCard} />
			</div>

			<div>
				Mop Creature Art
				<img src={creatureArt} />
			</div>
			<PageViewMetrics route="assets" />
			</section>
		</>
	);
}
