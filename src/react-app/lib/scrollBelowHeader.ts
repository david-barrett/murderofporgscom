/** Scroll an element to just below the site header, which stays at the top of the screen. */
export function scrollBelowHeader(element: HTMLElement) {
  const headerHeight = document.querySelector(".site-header")?.clientHeight ?? 0;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollBy({
    top: element.getBoundingClientRect().top - headerHeight - 12,
    behavior: calm ? "auto" : "smooth",
  });
}
