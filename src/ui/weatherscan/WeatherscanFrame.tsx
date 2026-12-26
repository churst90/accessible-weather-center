import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { LdlCrawl } from "./LdlCrawl";
import type { FaaClient } from "../../core/weather/FaaClient";
import { SCENE_TITLE_ID } from "../scenes/sceneSemantics";
import { isModalOpen } from "../../a11y/modality";
import { isEditable } from "../../a11y/KeyboardRouter";

interface Props {
  sceneTitle: string;
  /** The place the scene is about. Said after the title, not painted: the
   *  heading names every scene's region, and a screen-reader user who has
   *  switched favorites otherwise can't tell which place they're reading. */
  scenePlace?: string;
  alertCount: number;
  children: ReactNode;
  /** The Weather Radio station playing. Plain text, not a live region: the
   *  keys that change it say so themselves. */
  radioLabel?: string | null;
  statusHint?: string;
  /** True during a severe-weather interrupt — triggers the orange visual takeover. */
  severeInterrupt?: boolean;
  /** Scrolling ticker text (alert headlines), shown at the bottom during interrupts. */
  tickerText?: string;
  /** Active theme id — drives theme-specific chrome (e.g. IS2 LDL crawl). */
  themeId?: string;
  /** FAA client wired into the IS2 Lower Display Line crawl. */
  faa?: FaaClient;
  /** Condition key for the current observation — drives the small weather
   *  icon shown next to the LDL section label. */
  ldlIconName?: string;
  /**
   * The Weatherscan V2 left column, when the active machine declares one.
   * Passing it switches the frame from a vertical flex flow to the measured
   * 224/496 grid; omitting it leaves every other machine exactly as it was.
   */
  lbar?: ReactNode;
  /**
   * The WeatherStar 4000 v2 always-on footer bar, when the active machine
   * declares one. Takes the bottom slot, so it replaces the hotkey status bar
   * the way the LDL crawl does on the machines that ran one.
   */
  footer?: ReactNode;
  /**
   * Wrap the scene in the IntelliStar 2 LOT8s window instead of letting it
   * fill the stage. Given a function so the frame stays ignorant of what the
   * wrapper is — it hands over the children and gets a tree back.
   */
  windowed?: (scene: ReactNode) => ReactNode;
  /**
   * Which header treatment to paint. The WeatherStar 4000 v2 ran a
   * pink/magenta parallelogram on the radar and orange everywhere else, and
   * the pink one is taller because it carries the PRECIP ramp.
   */
  headerVariant?: "radar";
  /** Extra chrome inside the header band — the PRECIP ramp lives here. */
  headerExtra?: ReactNode;
  /**
   * The Weatherscan city ticker for the bottom strip. Ranks below a severe
   * crawl and above the LDL: the real V2 ran the ticker as its default
   * bottom content, and an emergency has to be able to take the slot.
   */
  cityTicker?: ReactNode;
  /**
   * Focus target for the stage. App owns the policy for WHEN to focus it —
   * see focusStage() there — because the rules depend on the scheduler, the
   * view mode and whether a dialog is open, none of which the frame knows.
   */
  stageRef?: RefObject<HTMLDivElement>;
}

/**
 * The decorative outer frame: header with clock, alert banner if any,
 * stage area for the current scene, the corner bug, and a bottom status
 * bar with hotkey hints.
 *
 * An inner wrapper carries role="application" so NVDA and JAWS switch to
 * focus mode and the app's own arrow/letter handlers receive keys instead of
 * the virtual cursor. Two details matter and were both wrong before:
 *
 *   - The role is NOT on <main>. An explicit role overrides the implicit
 *     one, so putting it there deleted the only `main` landmark in the
 *     document and left NVDA's D-cycling and main quick-nav with nowhere to
 *     land.
 *   - The wrapper is FOCUSABLE and something actually focuses it. It is
 *     a Tab stop too (tabIndex 0): NVDA's browse cursor never puts focus on
 *     an application, so with focus anywhere else Tab is the one way back
 *     in, and without it the arrows and Page Down simply stopped working. role="application" alone does nothing at all: the mode switch
 *     happens when DOM focus is inside the element, and until this change
 *     there was not one focusable element in the whole app outside the
 *     dialogs, so focus sat on <body> for the entire session and every
 *     single-key shortcut was being eaten by browse-mode quick-nav.
 *
 * Decorative elements (clock, bug, alert banner emoji) are aria-hidden —
 * the announcer is the source of truth for assistive tech.
 */
export function WeatherscanFrame({ sceneTitle, scenePlace, alertCount, children, radioLabel, statusHint, severeInterrupt, tickerText, themeId, faa, ldlIconName, lbar, footer, windowed, headerVariant, headerExtra, cityTicker, stageRef }: Props) {
  // LDL (Lower Display Line) crawl — shown on every TWC era that historically ran a
  // persistent bottom crawl: Weatherscan (1999+), WeatherStar XL (post-2005),
  // IntelliStar 1 (2003+), and IntelliStar 2 HD / Jr HD (2013+). WS4000-era
  // themes keep the hotkey status bar instead — no persistent crawl on those.
  const LDL_THEMES = new Set([
    "weatherscan-local", "weatherscan-v1", "weatherscan-v2",
    "weatherstarxl", "intellistar1", "intellistar2",
  ]);
  const showLdl = !!themeId && LDL_THEMES.has(themeId) && !!faa && !severeInterrupt;
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // The item the arrow keys are on is marked aria-current by its scene. When
  // the stage scrolls (zoomed, or a short window), it could be marked out of
  // sight, so the mark brings it into view. One observer here covers every
  // scene, including one added later.
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const main = mainRef.current;
    if (!main || typeof MutationObserver === "undefined") return;
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as Element;
        if (el.getAttribute("aria-current") === "true") el.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "auto" });
      }
    });
    mo.observe(main, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
    return () => mo.disconnect();
  }, []);

  // Shift+Up / Shift+Down scroll the scene by most of a screen. The arrows
  // themselves walk the scene's items, and the stage isn't a tab stop (the
  // L-bar has none in its chrome), so without these a zoomed scene's text
  // between items, such as a summary above the columns, had no way into
  // view by keyboard. In a very short window the whole page scrolls instead
  // of the stage (weatherscan.css), so that is scrolled when the stage can't.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (isModalOpen() || isEditable(e.target)) return;
      const main = mainRef.current;
      if (!main) return;
      e.preventDefault();
      const sign = e.key === "ArrowDown" ? 1 : -1;
      // The IntelliStar 2 has one window, and it scrolls inside a stage that doesn't.
      const box = main.querySelector<HTMLElement>(".lot8s-window-content");
      const scroller = main.scrollHeight > main.clientHeight ? main : box && box.scrollHeight > box.clientHeight ? box : null;
      if (scroller) scroller.scrollBy({ top: sign * scroller.clientHeight * 0.8, behavior: "auto" });
      else window.scrollBy({ top: sign * window.innerHeight * 0.8, behavior: "auto" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });

  // Era logos — rendered unconditionally; CSS hides them on themes where
  // they're not era-authentic. Marked aria-hidden since the header <h1>
  // already carries the semantic brand for assistive tech.
  const twcLogoShown = !!themeId && [
    "weatherscan-local", "weatherscan-v1", "weatherscan-v2",
    "weatherstarxl", "intellistar1", "intellistar2",
  ].includes(themeId);
  const intellistarBugShown = !!themeId && ["intellistar1", "intellistar2"].includes(themeId);

  return (
    <div className={`ws-frame${severeInterrupt ? " ws-severe" : ""}${lbar ? " ws-lbar" : ""}${windowed ? " ws-windowed" : ""}`}>
      <header className="ws-header" data-variant={headerVariant}>
        {twcLogoShown && (
          <img
            className="ws-twc-logo"
            src="/assets/shared/logos/twc/TWC_Logo.png"
            alt=""
            aria-hidden="true"
          />
        )}
        <h1 className="ws-title">Accessible Weather Center</h1>
        {headerExtra}
        {radioLabel && <div className="ws-radio">{radioLabel}</div>}
        <div className="ws-clock" aria-hidden="true">{time}</div>
      </header>
      {alertCount > 0 && (
        <div className="ws-alert-banner" aria-hidden="true">
          {severeInterrupt ? "SEVERE WEATHER ALERT" : `${alertCount} active alert${alertCount === 1 ? "" : "s"}`}
        </div>
      )}
      <main className="ws-stage" ref={mainRef}>
        {/* Outside the application wrapper on purpose. The heading names the
            landmark, not the widget, so browse mode reads heading -> region
            -> content in that order. */}
        {/* Each scene's <section> takes its name from this, by id. */}
        <h2 className="ws-scene-title" id={SCENE_TITLE_ID}>
          {sceneTitle}
          {scenePlace && <span className="sr-only"> for {scenePlace}</span>}
        </h2>
        {/* The accessible name is a constant two words, and deliberately does
            NOT contain the scene title: the scene name is already spoken by
            the <h2> and by the scene's region, which the <h2> names, and
            this used to be a third copy with twenty words of instructions
            bolted on, re-read on every focus. The instructions live in the
            startup announcement, Shift+F1 and the Help dialog. No
            aria-keyshortcuts: NVDA reads it out on every focus, so coming
            back from a view said "PageDown PageUp Control+ArrowRight…". */}
        <div
          className="ws-stage-app"
          role="application"
          aria-label="Weather display"
          tabIndex={0}
          ref={stageRef}
        >
          {windowed ? windowed(children) : children}
        </div>
        {intellistarBugShown ? (
          <img
            className="ws-bug ws-bug-is"
            src="/assets/shared/logos/intellistar/IntelliStar_HQ.png"
            alt=""
            aria-hidden="true"
          />
        ) : (
          <div className="ws-bug" aria-hidden="true">AWC · LIVE</div>
        )}
      </main>
      {/* After the stage in the DOM, painted to its left by the grid. Browse
          mode should reach the scene before the persistent sidebar. */}
      {lbar}
      {severeInterrupt && tickerText ? (
        <div className="ws-ticker" role="region" aria-label="Severe weather alert crawl">
          <div className="ws-ticker-content" aria-hidden="true">{tickerText}</div>
          <ul className="sr-only">
            {tickerText.split("  ///  ").map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        </div>
      ) : cityTicker ? (
        cityTicker
      ) : showLdl ? (
        <LdlCrawl faa={faa!} leadItems={[`${sceneTitle.toUpperCase()}`]} leadIconName={ldlIconName} />
      ) : footer ? (
        footer
      ) : (
        <div className="ws-status-bar" aria-hidden="true">
          <span>PgDn PgUp scenes</span>
          <span>← → ↑ ↓ navigate</span>
          <span>M favorites</span>
          <span>N map nav</span>
          <span>Space pause</span>
          <span>, settings</span>
          <span>? help</span>
          <span>Esc silence</span>
          {statusHint && <span style={{ marginLeft: "auto", color: "var(--ws-accent-warm)" }}>{statusHint}</span>}
        </div>
      )}
    </div>
  );
}
