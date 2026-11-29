/**
 * What's new: this version's part of WHATS-NEW.md, shown once on the first
 * start of a newer version, and from Settings → Updates and media any time.
 *
 * The file is built in as __WHATS_NEW__ (vite.config.ts), so the notes are
 * the ones this version shipped with, online or not.
 */

/** Above zero when `a` is newer than `b`. Unreadable versions sort lowest.
 *  As electron/updater.ts, which the page can't import. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number) ?? null;
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return (x ? 1 : 0) - (y ? 1 : 0);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export interface WhatsNewItem {
  /** The bold lead-in, "Storm outlooks.", or empty for a plain paragraph. */
  lead: string;
  text: string;
}

export interface WhatsNew {
  version: string;
  /** "29 November 2026", when the heading has one. */
  date: string;
  items: WhatsNewItem[];
}

/** Markdown's inline marks, said as plain words: links as their text, code
 *  and emphasis as what they hold. */
function plain(md: string): string {
  return md
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^\w*])\*([^*\s][^*]*)\*(?![\w*])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** `version`'s section of WHATS-NEW.md, or null when it has none. */
export function whatsNewFor(md: string, version: string): WhatsNew | null {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => {
    const m = /^##\s+(\S+)/.exec(l);
    return !!m && m[1] === version;
  });
  if (start < 0) return null;
  const date = /^##\s+\S+\s+[—–-]\s+(.+)$/.exec(lines[start])?.[1].trim() ?? "";
  const body: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (/^##?\s/.test(l)) break;
    body.push(l);
  }
  const items: WhatsNewItem[] = [];
  for (const para of body.join("\n").split(/\n\s*\n/)) {
    const raw = para.replace(/^[-*]\s+/gm, "").trim();
    if (!raw) continue;
    const m = /^\*\*([^*]+)\*\*\s*/.exec(raw);
    items.push(m ? { lead: plain(m[1]), text: plain(raw.slice(m[0].length)) } : { lead: "", text: plain(raw) });
  }
  return items.length > 0 ? { version, date, items } : null;
}

/**
 * Whether to show What's new at this start: a version newer than the one
 * that last ran. With none recorded, only for someone already set up, who
 * came from a version before this was recorded; never on a first run.
 */
export function showWhatsNew(lastVersion: string | null, current: string, setUp: boolean): boolean {
  if (lastVersion === null) return setUp;
  return compareVersions(current, lastVersion) > 0;
}
