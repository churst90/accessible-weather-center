import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function matches(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(QUERY).matches;
}

/**
 * `prefers-reduced-motion`, as a value JavaScript can act on.
 *
 * CSS can freeze a crawl but not a canvas radar loop or an animated GIF,
 * WEBP or APNG, so those are swapped or stopped in code. The first render
 * reads the preference synchronously: starting at `false` and correcting in
 * an effect would show one frame of the motion the viewer asked not to see.
 *
 * The OS preference is the only input. If the app ever gets its own motion
 * setting it should be OR-ed in here, so it can add stillness but never
 * override the OS back into motion.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(matches);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(QUERY);
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    // Safari below 14 has no addEventListener on MediaQueryList.
    if (mq.addEventListener) {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);
  return reduced;
}
