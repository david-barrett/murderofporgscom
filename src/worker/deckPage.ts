import type { DeckPreview } from "../lib/deckPreview";

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Add a shared deck's details to the page's HTML. WhatsApp, Discord and similar
 * apps read only the HTML, so they never see the tags that React adds later.
 */
export function addDeckPreviewTags(
  page: Response,
  preview: DeckPreview,
  pageUrl: string
): Response {
  const imageUrl = new URL(preview.imagePath, pageUrl).toString();
  const tags: Array<["property" | "name", string, string]> = [
    ["property", "og:title", preview.title],
    ["property", "og:description", preview.description],
    ["property", "og:type", "website"],
    ["property", "og:site_name", "Murder of Porgs"],
    ["property", "og:url", pageUrl],
    ["property", "og:image", imageUrl],
    ["property", "og:image:alt", preview.imageAlt],
    ["name", "twitter:card", "summary_large_image"],
  ];
  const html = tags
    .map(([kind, key, value]) => `<meta ${kind}="${key}" content="${escapeAttribute(value)}" />`)
    .join("\n\t\t");

  const rewritten = new HTMLRewriter()
    .on("title", {
      element(el) {
        el.setInnerContent(`${preview.title} | Murder of Porgs`);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute("content", preview.description);
      },
    })
    .on("head", {
      element(el) {
        el.append(`${html}\n\t`, { html: true });
      },
    })
    .transform(page);

  // The HTML now differs for each deck, so the asset's ETag no longer fits it.
  const headers = new Headers(rewritten.headers);
  headers.delete("ETag");
  headers.delete("Content-Length");
  return new Response(rewritten.body, { status: rewritten.status, headers });
}
