import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Keeps the deck on screen in the page address as ?d=<token>, so the address
 * always links to it. Changes replace the address rather than adding history.
 *
 * `onChange` gets the token when the page opens, or when the address changes in
 * any other way than through `updateAddress`. It gets null if there is no deck.
 */
export function useDeckAddress(onChange: (token: string | null) => void) {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlToken = searchParams.get("d");
  // The token for the deck on screen, so the page doesn't load its own change.
  const shownToken = useRef<string | null>(null);

  const updateAddress = (
    token: string | null,
    editOthers?: (params: URLSearchParams) => void
  ) => {
    shownToken.current = token;
    // Read the address itself: a reply can arrive after the last render this function saw
    const current = new URLSearchParams(window.location.search).get("d");
    if (token === current && !editOthers) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (token) next.set("d", token);
        else next.delete("d");
        editOthers?.(next);
        return next;
      },
      { replace: true }
    );
  };

  useEffect(() => {
    if (urlToken && urlToken === shownToken.current) return;
    shownToken.current = urlToken;
    onChange(urlToken);
    // Run only when the deck in the address changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlToken]);

  return { searchParams, updateAddress };
}
