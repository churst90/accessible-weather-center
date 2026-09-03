import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { AnnouncementQueue, AnnouncementState, Announcement } from "../../a11y/AnnouncementQueue";

interface Props {
  queue: AnnouncementQueue;
}

/**
 * The four aria-live regions screen readers consume.
 *
 * They are PORTALED OUT OF #root, and that is the whole reason this file
 * changed. ModalDialog marks #root `inert` while a dialog is open, and an
 * inert subtree is removed from the accessibility tree — so every channel
 * went dark for the lifetime of any dialog, including severe-weather alerts
 * (the rotation and AlertWatcher keep running behind it) and including the
 * entire first-run flow, whose only feedback channel is this component. On a
 * fresh install "enter your five digit ZIP code" was never spoken.
 *
 * Escaping `inert` is necessary but was not sufficient: Blink implements
 * `aria-modal="true"` by pruning the accessibility tree outside the dialog,
 * which would have pruned these regions in their new home too. ModalDialog
 * therefore drops `aria-modal` and relies on `inert` alone — see the comment
 * there.
 *
 * Shape requirements, all load-bearing:
 *   - Four sibling regions, never nested. Mutation attribution for a live
 *     region inside another live region varies by engine.
 *   - Present, empty and stable from first paint. Content already in an alert
 *     region at load is NOT announced, so empty-at-load is what makes the
 *     first announcement work.
 *   - aria-atomic="true" everywhere: "region changed, read all of it" is the
 *     single best-supported live-region behaviour across NVDA, JAWS, Orca and
 *     VoiceOver. The append/log model (aria-atomic=false + role=log) would
 *     make pacing unnecessary, and is also where all the cross-AT variance
 *     lives. Uniform atomic re-read is the right risk trade for an app whose
 *     author cannot drive three screen readers on three platforms.
 *   - aria-relevant is left at its default. Setting "all" would add
 *     `removals`, and every write removes the previous child.
 *   - The clip styles are inline rather than `.sr-only`, because these
 *     elements live outside the React tree that imports the stylesheet and
 *     must never be able to render visibly.
 */
export function AnnouncementRegion({ queue }: Props) {
  const [state, setState] = useState<AnnouncementState>({
    alert: null, ui: null, navigation: null, polite: null
  });
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    return queue.subscribe(setState);
  }, [queue]);

  useEffect(() => {
    setHost(getLiveHost());
  }, []);

  if (!host) return null;

  return createPortal(
    <>
      {/* Weather products only. role="alert" earns its keep precisely
          because nothing else can fire it: JAWS's "Alert" prefix and NVDA's
          precedence become a reliable earcon for "this is NWS". The
          attributes are written out rather than left implicit in the role —
          Orca reads the browser's exposed live properties rather than
          deriving them from the role, and older JAWS keyed off the literal
          attribute. Redundant to a spec-perfect UA, and free. */}
      <Region
        testId="awc-live-alert"
        role="alert"
        live="assertive"
        announcement={state.alert}
      />
      {/* Mode and transport chrome. Assertive delivery WITHOUT role="alert":
          this is chrome, not an emergency, and letting it carry the alert
          prefix is what trained users to ignore the prefix. */}
      <Region
        testId="awc-live-ui"
        live="assertive"
        announcement={state.ui}
      />
      {/* Keypress feedback. Same reasoning as `ui`. */}
      <Region
        testId="awc-live-navigation"
        live="assertive"
        announcement={state.navigation}
      />
      <Region
        testId="awc-live-polite"
        role="status"
        live="polite"
        announcement={state.polite}
      />
    </>,
    host
  );
}

const CLIP: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: 0,
};

function Region({
  testId, role, live, announcement,
}: {
  testId: string;
  role?: string;
  live: "polite" | "assertive";
  announcement: Announcement | null;
}) {
  return (
    <div
      style={CLIP}
      role={role}
      aria-live={live}
      aria-atomic="true"
      data-testid={testId}
    >
      {/* The text lives in a KEYED CHILD, not in a bare text node.
          aria-live only fires on mutation, so announcing the same string
          twice used to say nothing the second time. The old fix suffixed a
          zero-width space on alternating ids — which failed whenever two
          same-channel announcements landed on the same parity (one id
          counter was shared across every channel), and which leaked U+200B
          into textContent, and therefore onto braille displays.

          Changing the key unmounts the old span and mounts a new one. That
          is a structural mutation inside an atomic region, so a byte-identical
          repeat still announces, with no invisible characters anywhere. */}
      {announcement && <span key={announcement.id}>{announcement.text}</span>}
    </div>
  );
}

/**
 * The regions live in a static host in index.html so they exist before React
 * mounts — the startup announcement and the first-run prompt cannot lose a
 * race against their own container. Created on demand only for tests, which
 * render into a bare document.
 */
function getLiveHost(): HTMLElement {
  const existing = document.getElementById("awc-live");
  if (existing) return existing;
  const el = document.createElement("div");
  el.id = "awc-live";
  document.body.appendChild(el);
  return el;
}
