import type { WrappedSummary } from "../../lib/wrapped";

export type ExportAspect = "portrait" | "landscape";

function roundRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.arcTo(x + w, y, x + w, y + h, r);
	ctx.arcTo(x + w, y + h, x, y + h, r);
	ctx.arcTo(x, y + h, x, y, r);
	ctx.arcTo(x, y, x + w, y, r);
	ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
	if (ctx.measureText(text).width <= maxWidth) return text;
	let out = text;
	while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
		out = out.slice(0, -1);
	}
	return `${out}…`;
}

export function exportWrappedPosterPng(
	summary: WrappedSummary,
	aspect: ExportAspect = "portrait",
): void {
	const width = aspect === "portrait" ? 1080 : 1200;
	const height = aspect === "portrait" ? 1350 : 675;

	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (!ctx) return;

	// Background gradient
	const bg = ctx.createLinearGradient(0, 0, width, height);
	bg.addColorStop(0, "#050816");
	bg.addColorStop(0.55, "#0b132b");
	bg.addColorStop(1, "#160d24");
	ctx.fillStyle = bg;
	ctx.fillRect(0, 0, width, height);

	// Subtle glow accents
	const glow1 = ctx.createRadialGradient(width * 0.15, height * 0.12, 20, width * 0.15, height * 0.12, 420);
	glow1.addColorStop(0, "rgba(34, 211, 238, 0.22)");
	glow1.addColorStop(1, "rgba(34, 211, 238, 0)");
	ctx.fillStyle = glow1;
	ctx.fillRect(0, 0, width, height);

	const glow2 = ctx.createRadialGradient(width * 0.85, height * 0.85, 20, width * 0.85, height * 0.85, 420);
	glow2.addColorStop(0, "rgba(245, 158, 11, 0.18)");
	glow2.addColorStop(1, "rgba(245, 158, 11, 0)");
	ctx.fillStyle = glow2;
	ctx.fillRect(0, 0, width, height);

	const pad = aspect === "portrait" ? 72 : 56;
	ctx.textBaseline = "top";

	// Header
	ctx.fillStyle = "#22d3ee";
	ctx.font = "700 22px Inter, system-ui, sans-serif";
	ctx.fillText("MURDER OF PORGS // KARABAST WRAPPED", pad, pad);

	ctx.fillStyle = "#f8fafc";
	ctx.font = aspect === "portrait" ? "800 54px Inter, system-ui, sans-serif" : "800 42px Inter, system-ui, sans-serif";
	ctx.fillText(truncateText(ctx, summary.username, width - pad * 2), pad, pad + 34);

	// Stat Strip
	const statTop = aspect === "portrait" ? pad + 126 : pad + 100;
	const statGap = 18;
	const statCols = 4;
	const statW = (width - pad * 2 - statGap * (statCols - 1)) / statCols;
	const statH = aspect === "portrait" ? 132 : 108;

	const stats = [
		{ label: "GAMES", value: String(summary.totalGames), color: "#f8fafc" },
		{ label: "WIN RATE", value: `${summary.overallWinRate}%`, color: "#34d399" },
		{ label: "RECORD", value: `${summary.totalWins}-${summary.totalLosses}`, color: "#38bdf8" },
		{ label: "LEADERS", value: String(summary.uniqueLeaders), color: "#fbbf24" },
	];

	stats.forEach((s, i) => {
		const x = pad + i * (statW + statGap);
		ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
		roundRect(ctx, x, statTop, statW, statH, 16);
		ctx.fill();
		ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
		ctx.lineWidth = 1.5;
		ctx.stroke();

		ctx.fillStyle = "#94a3b8";
		ctx.font = "700 16px Inter, system-ui, sans-serif";
		ctx.fillText(s.label, x + 18, statTop + 18);

		ctx.fillStyle = s.color;
		ctx.font = aspect === "portrait" ? "800 38px Inter, system-ui, sans-serif" : "800 32px Inter, system-ui, sans-serif";
		ctx.fillText(s.value, x + 18, statTop + 50);
	});

	// Leader + Base Pairings Box
	const listTop = statTop + statH + (aspect === "portrait" ? 36 : 24);
	const colWidth = aspect === "portrait" ? width - pad * 2 : (width - pad * 2 - 24) / 2;

	const drawSectionBox = (
		x: number,
		y: number,
		w: number,
		h: number,
		title: string,
		rows: Array<{ title: string; sub: string; right: string }>,
	) => {
		ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
		roundRect(ctx, x, y, w, h, 20);
		ctx.fill();
		ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
		ctx.lineWidth = 1.5;
		ctx.stroke();

		ctx.fillStyle = "#fbbf24";
		ctx.font = "700 18px Inter, system-ui, sans-serif";
		ctx.fillText(title, x + 24, y + 22);

		let rowY = y + 62;
		const rowStep = aspect === "portrait" ? 76 : 64;
		rows.forEach((row, idx) => {
			ctx.fillStyle = "#64748b";
			ctx.font = "800 22px Inter, system-ui, sans-serif";
			ctx.fillText(`#${idx + 1}`, x + 24, rowY + 4);

			ctx.fillStyle = "#f8fafc";
			ctx.font = "700 21px Inter, system-ui, sans-serif";
			ctx.fillText(truncateText(ctx, row.title, w - 210), x + 70, rowY);

			ctx.fillStyle = "#94a3b8";
			ctx.font = "500 16px Inter, system-ui, sans-serif";
			ctx.fillText(truncateText(ctx, row.sub, w - 210), x + 70, rowY + 28);

			ctx.fillStyle = "#34d399";
			ctx.font = "700 20px Inter, system-ui, sans-serif";
			const rightW = ctx.measureText(row.right).width;
			ctx.fillText(row.right, x + w - 24 - rightW, rowY + 8);

			rowY += rowStep;
		});
	};

	const pairingRows = summary.leaderBasePairings.slice(0, aspect === "portrait" ? 4 : 3).map((p) => ({
		title: `${p.leader.name} / ${p.base.name}`,
		sub: `${p.games} games across ${p.deckCount} ${p.deckCount === 1 ? "deck" : "decks"}`,
		right: `${p.winRate}% (${p.wins}-${p.losses})`,
	}));

	const deckRows = summary.topDecks.slice(0, aspect === "portrait" ? 4 : 3).map((d) => ({
		title: d.name,
		sub: `${d.leader.name} • ${d.base.name}`,
		right: `${d.winRate}% (${d.wins}-${d.losses})`,
	}));

	if (aspect === "portrait") {
		drawSectionBox(pad, listTop, colWidth, 385, "TOP LEADER + BASE PAIRINGS", pairingRows);
		drawSectionBox(pad, listTop + 410, colWidth, 385, "MOST PLAYED DECKS", deckRows);
	} else {
		const boxH = height - listTop - pad - 34;
		drawSectionBox(pad, listTop, colWidth, boxH, "TOP LEADER + BASE PAIRINGS", pairingRows);
		drawSectionBox(pad + colWidth + 24, listTop, colWidth, boxH, "MOST PLAYED DECKS", deckRows);
	}

	// Footer
	ctx.fillStyle = "#64748b";
	ctx.font = "600 18px Inter, system-ui, sans-serif";
	const footerLeft = summary.timePersona
		? `Style: ${summary.timePersona.title}`
		: summary.bestMatchup
			? `Best Matchup: vs ${summary.bestMatchup.opponentLeader.name} (${summary.bestMatchup.winRate}%)`
			: "murderofporgs.com/wrapped";
	ctx.fillText(footerLeft, pad, height - pad + 10);

	const siteLabel = "murderofporgs.com/wrapped";
	const siteW = ctx.measureText(siteLabel).width;
	ctx.fillText(siteLabel, width - pad - siteW, height - pad + 10);

	const link = document.createElement("a");
	link.download = `karabast-wrapped-${summary.username.replace(/[^a-z0-9_-]+/gi, "_")}-${aspect}.png`;
	link.href = canvas.toDataURL("image/png");
	link.click();
}
