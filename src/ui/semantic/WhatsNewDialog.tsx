import { ModalDialog } from "./ModalDialog";
import type { WhatsNew } from "../../core/update/whatsNew";

interface Props {
  open: boolean;
  notes: WhatsNew | null;
  /** This version, for the heading when there are no notes. */
  version: string;
  onClose: () => void;
  /** Escape closes the dialog; this silences speech first. */
  onEscape?: () => void;
}

/**
 * What's new in this version: shown once on the first start after an
 * update, and from Settings → Updates and media. Each change is its own paragraph with
 * its name in bold, as in WHATS-NEW.md, so it reads in order with the arrows.
 */
export function WhatsNewDialog({ open, notes, version, onClose, onEscape }: Props) {
  return (
    <ModalDialog open={open} onClose={onClose} onEscape={onEscape} labelledBy="awc-whatsnew-title" minWidth={520}>
      {/* Focus starts on the heading, not Close at the bottom, so the notes
          read from the top with the arrows. */}
      <h2 id="awc-whatsnew-title" tabIndex={-1} data-autofocus style={{ marginTop: 0 }}>
        What&apos;s new in version {version}
      </h2>
      {notes ? (
        <>
          {notes.date && <p style={{ color: "var(--ws-text-dim)", marginTop: 0 }}>Released {notes.date}.</p>}
          {notes.items.map((item, i) => (
            <p key={i}>
              {item.lead && <strong>{item.lead}</strong>}
              {item.lead && " "}
              {item.text}
            </p>
          ))}
        </>
      ) : (
        <p>This version&apos;s notes aren&apos;t in this copy of the app. They&apos;re on weather.codyhurst.com.</p>
      )}
      <button onClick={onClose} style={{ padding: "8px 16px", marginTop: 8 }}>
        Close (Esc)
      </button>
    </ModalDialog>
  );
}
