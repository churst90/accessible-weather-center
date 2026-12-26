import type { WeatherAlert } from "../types";
import { formatLocalDateTime, formatLocalTime } from "../time";
import { severityRank, type FreshChange } from "./AlertWatcher";

/**
 * The words of an alert's desktop notification, and of the tray's summary.
 *
 * A tray user hears the app's tone and gets this toast, and nothing else: a
 * hidden window has no accessibility tree, so the screen-reader announcement
 * never reaches them. So the toast carries what to know at a glance, in the
 * order it matters: what, until when, what to do, where the storm is, where.
 * What to do goes before the storm's position because a long toast is cut
 * from the end.
 *
 * The NWS headline is left out. It repeats the event and the times in NWS's
 * own shouting format, and when NWS omits it NwsClient falls back to the
 * event, which made the toast read "Tornado Warning / Tornado Warning".
 */

export interface AlertToast {
  title: string;
  body: string;
  /** Critical stays on screen until dismissed on most Linux daemons, and
   *  breaks through Focus Assist on Windows. Warnings only. */
  urgency: "critical" | "normal";
}

/** Longer than this, the instruction is left out: half an instruction is
 *  worse than none, and the full text is in the app. */
const INSTRUCTION_MAX = 300;
const AREA_MAX = 120;

/** The first sentence of NWS prose, which arrives hard-wrapped. */
function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const m = flat.match(/^.*?[.!?](?=\s|$)/);
  return m ? m[0] : `${flat}.`;
}

/**
 * NWS's "Smith, TX; Jones, TX; ..." list, cut between areas rather than
 * inside one, with the count of what was left out. Never "…": screen readers
 * say "dot dot dot", "ellipsis" or nothing.
 */
function areaLine(desc: string): string {
  const areas = desc.split(";").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  let shown = areas.length;
  while (shown > 1 && areas.slice(0, shown).join("; ").length > AREA_MAX) shown--;
  const rest = areas.length - shown;
  const head = areas.slice(0, shown).join("; ");
  return rest === 0 ? `${head}.` : `${head}; and ${rest} more area${rest === 1 ? "" : "s"}.`;
}

function dayKey(d: Date, timeZone: string | null | undefined): string {
  return formatLocalDateTime(d, timeZone, { year: "numeric", month: "numeric", day: "numeric" });
}

/**
 * "Until 4:00 PM CST", in the place's zone. A later day adds the weekday, and
 * one more than six days out adds the date. The hazard's end when NWS gives
 * one, else the message's expiry; "Until further notice" when it has no set
 * end, or there is neither.
 */
export function untilText(a: WeatherAlert, timeZone: string | null | undefined, now: Date = new Date()): string {
  const end = a.ends ?? (a.untilFurtherNotice ? null : a.expires);
  if (!end || Number.isNaN(end.getTime())) return "Until further notice";
  const time = { hour: "numeric", minute: "2-digit", timeZoneName: "short" } as const;
  if (dayKey(end, timeZone) === dayKey(now, timeZone)) {
    return `Until ${formatLocalTime(end, timeZone, time)}`;
  }
  const far = end.getTime() - now.getTime() > 6 * 86_400_000;
  const day = far ? { weekday: "long", month: "long", day: "numeric" } as const : { weekday: "long" } as const;
  return `Until ${formatLocalDateTime(end, timeZone, { ...day, ...time })}`;
}

/** `untilText` for the middle of a sentence: "until Saturday, 6:00 AM CST". */
export function untilPhrase(a: WeatherAlert, timeZone: string | null | undefined, now?: Date): string {
  return untilText(a, timeZone, now).replace(/^Until/, "until");
}

/** Linux only: Windows ignores urgency. */
export function isWarning(a: WeatherAlert): boolean {
  return /\bwarning$/i.test(a.event.trim()) || a.severity === "Extreme";
}

/** What happened to an alert: a fresh message, or its time running out. */
export type ToastChange = FreshChange | { kind: "ended" };

function title(a: WeatherAlert, change: ToastChange): string {
  switch (change.kind) {
    case "cancelled": return `${a.event}, cancelled`;
    case "ended": return `${a.event}, ended`;
    case "extended": return `${a.event}, extended`;
    case "upgraded": return `${a.event}, upgraded`;
    case "replaced": return change.fromEvent ? `${a.event}, replaces ${change.fromEvent}` : a.event;
    default: return a.event;
  }
}

/**
 * Every line ends in punctuation, because Narrator and NVDA often run the
 * lines together and do not speak the break.
 *
 * `placeName` is the home place the alert was fetched for. It says more to
 * the user than NWS's county list, which is the fallback. `motion` is the
 * warning's motion sentence (warningMotion.ts), when it has one, and `town`
 * the town or county the storm is in (stormTown.ts), which follows it.
 */
export function alertToast(
  a: WeatherAlert,
  change: ToastChange,
  timeZone: string | null | undefined,
  placeName?: string | null,
  now: Date = new Date(),
  motion: string | null = null,
  town: string | null = null
): AlertToast {
  // Over either way: when it ran until no longer matters, nor what to do.
  const cancelled = change.kind === "cancelled" || change.kind === "ended";
  const lines: string[] = [];
  if (!cancelled) {
    lines.push(`${untilText(a, timeZone, now)}.`);
    const instruction = a.instruction?.trim() ? firstSentence(a.instruction) : "";
    if (instruction && instruction.length <= INSTRUCTION_MAX) lines.push(instruction);
    if (motion) lines.push(motion);
    if (motion && town) lines.push(town);
  }
  if (placeName?.trim()) lines.push(`For ${placeName.trim()}.`);
  else if (a.affectedAreaDescription.trim()) lines.push(areaLine(a.affectedAreaDescription));
  return {
    title: title(a, change),
    body: lines.join("\n"),
    urgency: !cancelled && isWarning(a) ? "critical" : "normal"
  };
}

/**
 * A warning reissued with nothing changed but where the storm is, toasted
 * only when the storm is coming for the place, so a tray user still hears
 * of it. Normal urgency: it is news about a warning already in hand.
 */
export function motionUpdateToast(a: WeatherAlert, motion: string, placeName?: string | null, town: string | null = null): AlertToast {
  const lines = town ? [motion, town] : [motion];
  if (placeName?.trim()) lines.push(`For ${placeName.trim()}.`);
  return { title: `${a.event}, storm update`, body: lines.join("\n"), urgency: "normal" };
}

/** Spoken, politely, for an update that changed nothing the user acts on. */
export function continuedText(a: WeatherAlert, timeZone: string | null | undefined, now: Date = new Date()): string {
  return `${a.event} continues ${untilPhrase(a, timeZone, now)}.`;
}

export interface TraySummary {
  /** The tray icon's tooltip, without the app's name: the main process adds
   *  it where the system doesn't say it already. */
  tooltip: string;
  /** The first line of the tray menu. */
  status: string;
}

export function traySummary(all: readonly WeatherAlert[]): TraySummary {
  const alerts = all.filter((a) => a.messageType !== "Cancel");
  const events = [...alerts]
    .sort((x, y) => severityRank(y.severity) - severityRank(x.severity))
    .map((a) => a.event)
    .filter((e, i, all) => all.indexOf(e) === i);
  if (events.length === 0) return { tooltip: "No alerts", status: "No alerts in effect" };
  if (alerts.length === 1) return { tooltip: `${events[0]} in effect`, status: `${events[0]} in effect` };
  return { tooltip: `${alerts.length} alerts in effect`, status: `Alerts in effect: ${events.join(", ")}` };
}
