import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

/** The system asks for less motion, whatever the app's own setting. */
export function systemReducesMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(QUERY).matches;
}

function read(): boolean {
  return (typeof document !== "undefined" && document.body?.dataset.motion === "reduce") || systemReducesMotion();
}

/**
 * Whether to hold still: the app's Reduce motion setting, or the system's
 * `prefers-reduced-motion`. App.tsx writes the setting OR-ed with the
 * system's to `body[data-motion]`, which the CSS follows; this follows that
 * attribute and the system too, so it can add stillness but never put the
 * system back into motion.
 *
 * CSS can freeze a crawl but not a canvas radar loop or an animated GIF,
 * WEBP or APNG, so those are swapped or stopped in code. The first render
 * reads the preference synchronously: starting at `false` and correcting in
 * an effect would show one frame of the motion the viewer asked not to see.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(read);
  useEffect(() => {
    const update = () => setReduced(read());
    update();
    const mo = typeof MutationObserver !== "undefined" && typeof document !== "undefined" ? new MutationObserver(update) : null;
    mo?.observe(document.body, { attributes: true, attributeFilter: ["data-motion"] });
    const mq = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY) : null;
    // Safari below 14 has no addEventListener on MediaQueryList.
    if (mq?.addEventListener) mq.addEventListener("change", update);
    else mq?.addListener(update);
    return () => {
      mo?.disconnect();
      if (mq?.removeEventListener) mq.removeEventListener("change", update);
      else mq?.removeListener(update);
    };
  }, []);
  return reduced;
}
