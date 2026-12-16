import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { anchorOf } from "@/lib/anchor";

/**
 * Scroll to the element the address's `#name` names once the page has drawn it (`ready`): on a
 * direct load and on a link inside the application alike. Once for each navigation, so a reload of
 * the page's data does not pull the person back while they read.
 */
export function useScrollToHash(ready: boolean) {
  const { hash, key } = useLocation();
  const done = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = anchorOf(hash);
    if (!ready || !id || done.current === key) return;
    const el = document.getElementById(id);
    if (!el) return;
    done.current = key;
    el.scrollIntoView({ block: "start" });
  }, [ready, hash, key]);
}
