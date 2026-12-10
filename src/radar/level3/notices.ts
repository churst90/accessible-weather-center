/**
 * The radar's notifications, kept to a few on an outbreak day.
 *
 * A tornado signature or debris (critical) is always a notification of its
 * own. Of the rest, NOTICE_BURST may go out in any NOTICE_WINDOW_MS; past
 * that, a batch's others are one notification that names each, so nothing
 * is dropped, only gathered: "4 radar notices", their titles, and where
 * to read them all.
 * One left over goes out as itself, as one notification either way.
 */
import type { RadarNotice } from "./service";

export const NOTICE_BURST = 3;
export const NOTICE_WINDOW_MS = 10 * 60_000;
/** As the narration's notification bodies; the tail is past it. */
const BODY_CHARS = 200;
const TAIL = " Map Navigation's Storms mode has them all.";

export class NoticeGate {
  /** When each ordinary notification went out, within the window. */
  private sent: number[] = [];

  /** The notifications to send for one batch, in its order. */
  pass(notices: readonly RadarNotice[], now: number): RadarNotice[] {
    this.sent = this.sent.filter((t) => now - t < NOTICE_WINDOW_MS);
    const out: RadarNotice[] = [];
    const over: RadarNotice[] = [];
    for (const n of notices) {
      if (n.urgency === "critical") out.push(n);
      else if (this.sent.length < NOTICE_BURST) {
        this.sent.push(now);
        out.push(n);
      } else over.push(n);
    }
    if (over.length === 1) out.push(over[0]);
    if (over.length > 1) out.push(gathered(over));
    return out;
  }
}

/** "4 radar notices": each one's title, as many as fit, how many more, and where they all are. */
export function gathered(notices: readonly RadarNotice[]): RadarNotice {
  const titles = notices.map((n) => n.title.replace(/\.$/, ""));
  let body = "";
  for (let i = 0; i < titles.length; i++) {
    const rest = titles.length - i - 1;
    const next = `${body ? `${body}. ` : ""}${titles[i]}`;
    const tail = rest ? `. And ${rest} more.` : ".";
    if (body && next.length + tail.length > BODY_CHARS) {
      body = `${body}. And ${titles.length - i} more.`;
      return { title: `${notices.length} radar notices`, body: body + TAIL, urgency: "normal" };
    }
    body = next;
  }
  return { title: `${notices.length} radar notices`, body: `${body}.${TAIL}`, urgency: "normal" };
}
