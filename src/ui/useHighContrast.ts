import { useEffect, useState } from "react";

function read(): boolean {
  return typeof document !== "undefined" && document.body?.dataset.contrast === "high";
}

/**
 * Whether high contrast is in effect, for code that draws rather than
 * styles. App.tsx is the one place that decides it (the setting, or the
 * system asking for more contrast) and writes it to `body[data-contrast]`;
 * this follows that attribute, so it can never disagree with the CSS.
 */
export function useHighContrast(): boolean {
  const [hc, setHc] = useState(read);
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    setHc(read());
    const mo = new MutationObserver(() => setHc(read()));
    mo.observe(document.body, { attributes: true, attributeFilter: ["data-contrast"] });
    return () => mo.disconnect();
  }, []);
  return hc;
}
