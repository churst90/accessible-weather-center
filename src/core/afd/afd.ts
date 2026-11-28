import { issuedFromHeader, zTime } from "../discussions/discussion";

/**
 * The Area Forecast Discussion: the local office's written reasoning, two to
 * four times a day plus updates. Read from the product text as NWS sends it
 * (api.weather.gov products, type AFD, at the office).
 *
 * The grammar is loose but regular. A header ("Area Forecast Discussion",
 * "National Weather Service Norman OK", the time), sometimes a note of what
 * an update changed ("...New AVIATION..." or a free line, "updated aviation
 * discussion"), then sections. A section starts ".NAME..." on a new line,
 * maybe with a period, "(Saturday through Sunday night)" or "/Through
 * Friday/", and maybe its own time, "Issued at 1135 AM CST Fri Nov 27 2026"
 * or Los Angeles's "27/937 AM.", which is older than the product when the
 * section was carried over unchanged. It ends at "&&" or the next section.
 * After "$$", who wrote each: "SHORT TERM...14".
 *
 * Nothing the forecaster wrote is reworded. Line wrapping is folded so the
 * text reflows; the point table and bullets keep their shape.
 */

/** One row of the point table: "Oklahoma City OK  39  62  40  52 /   0   0   0   0". */
export interface PointRow {
  place: string;
  temps: number[];
  /** Chance of rain or snow, percent, one per period. */
  pops: number[];
}

export type AfdBlock =
  | { kind: "paragraph"; text: string }
  /** "Key Messages..." or "***UPDATE***" inside a section. */
  | { kind: "subheading"; text: string }
  | { kind: "list"; items: string[] }
  /** `firstIsLow`: whether the temperatures run low, high, low... or high,
   *  low, high...; read from the numbers, the text doesn't say. Null when
   *  they don't tell. */
  | { kind: "points"; rows: PointRow[]; firstIsLow: boolean | null };

export interface AfdSection {
  /** As written, without the office: "SHORT TERM", "WATCHES/WARNINGS/ADVISORIES". */
  name: string;
  /** For reading: "Short term", "Watches, warnings and advisories". */
  title: string;
  /** "Saturday through Sunday night", "06Z TAFS", "Through Friday". */
  period: string | null;
  /** The section's own time, when it gives one. */
  written: Date | null;
  /** Named in the product's update note. */
  updated: boolean;
  /** "14", "Loconto/Nocera": who wrote it, from the list after "$$". */
  author: string | null;
  blocks: AfdBlock[];
}

export interface Afd {
  /** "OUN". */
  office: string;
  /** "Norman OK". */
  officeName: string;
  /** "Area Forecast Discussion"; Anchorage's is "Southcentral and Southwest
   *  Alaska Forecast Discussion". */
  title: string;
  issued: Date;
  /** What the update changed, in the office's words: "New AVIATION". */
  note: string | null;
  sections: AfdSection[];
}

/** Names whose reading isn't just the name in sentence case. */
const TITLES: Record<string, string> = {
  "PREV DISCUSSION": "Previous discussion",
  "PRELIMINARY POINT TEMPS/POPS": "Preliminary point temperatures and chances of precipitation",
  "WATCHES/WARNINGS/ADVISORIES": "Watches, warnings and advisories",
  "TIDES/COASTAL FLOODING": "Tides and coastal flooding",
  "TEMPS/POPS": "Temperatures and chances of precipitation"
};

/** "SHORT TERM" reads "Short term". A name not in TITLES keeps its words'
 *  capitals, "Short Term Forecast Southcentral Alaska", so places stay
 *  proper nouns. */
export function sectionTitle(name: string): string {
  const known = TITLES[name];
  if (known) return known;
  if (name.split(" ").length <= 3 && /^[A-Z ]+$/.test(name)) {
    const s = name.toLowerCase();
    return s[0].toUpperCase() + s.slice(1);
  }
  return name.replace(/[A-Za-z]+/g, (w) => w[0] + w.slice(1).toLowerCase());
}

const BULLET = /^[-*•]\s+/;
/** Place, then two spaces or more, temperatures, a slash, chances. */
const POINT_ROW = /^(\S.*?)\s{2,}(-?\d+(?:\s+-?\d+)*)\s*\/\s*(\d+(?:\s+\d+)*)\s*$/;

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Low, high, low... or high, low, high: most rows agree. */
function firstIsLow(rows: readonly PointRow[]): boolean | null {
  let vote = 0;
  for (const r of rows) {
    if (r.temps.length < 2 || r.temps[0] === r.temps[1]) continue;
    vote += r.temps[0] < r.temps[1] ? 1 : -1;
  }
  return vote === 0 ? null : vote > 0;
}

/** A section's text, cut at blank lines, as blocks. */
function blocksOf(lines: readonly string[]): AfdBlock[] {
  const chunks: string[][] = [[]];
  for (const line of lines) {
    if (line.trim() === "") {
      if (chunks[chunks.length - 1].length > 0) chunks.push([]);
    } else {
      chunks[chunks.length - 1].push(line.trimEnd());
    }
  }
  const out: AfdBlock[] = [];
  for (const chunk of chunks) {
    if (chunk.length === 0) continue;
    const prev = out[out.length - 1];
    const rows = chunk.map((l) => POINT_ROW.exec(l.trim()));
    if (rows.every(Boolean)) {
      const parsed = rows.map((m) => ({
        place: m![1].trim(),
        temps: m![2].split(/\s+/).map(Number),
        pops: m![3].split(/\s+/).map(Number)
      }));
      if (prev?.kind === "points") prev.rows.push(...parsed);
      else out.push({ kind: "points", rows: parsed, firstIsLow: null });
      continue;
    }
    if (BULLET.test(chunk[0].trim())) {
      const items: string[] = [];
      for (const l of chunk) {
        const t = l.trim();
        if (BULLET.test(t)) items.push(t.replace(BULLET, ""));
        else items[items.length - 1] += ` ${t}`;
      }
      const tidy = items.map(oneLine);
      // Bullets a blank line apart are still one list.
      if (prev?.kind === "list") prev.items.push(...tidy);
      else out.push({ kind: "list", items: tidy });
      continue;
    }
    if (chunk.length === 1) {
      const t = chunk[0].trim();
      const starred = /^\*{2,}\s*(.+?)\s*\*{2,}$/.exec(t);
      const dotted = /^([A-Za-z][\w /&,-]{0,40}?)\s*\.{3,}$/.exec(t);
      if (starred || dotted) {
        out.push({ kind: "subheading", text: (starred ?? dotted)![1] });
        continue;
      }
    }
    out.push({ kind: "paragraph", text: oneLine(chunk.join(" ")) });
  }
  for (const b of out) if (b.kind === "points") b.firstIsLow = firstIsLow(b.rows);
  return out;
}

/** Los Angeles writes a section's time after its name: "27/937 AM." in the
 *  office's zone, or "27/1735Z." */
function sectionStamp(s: string, header: RegExpExecArray | null, issued: Date): Date | null {
  const z = /^(\d{1,2})\/(\d{4})Z\.?$/.exec(s);
  if (z) return zTime(`${z[1].padStart(2, "0")}${z[2]}Z`, issued);
  const local = /^(\d{1,2})\/(\d{3,4}) (AM|PM)\.?$/.exec(s);
  if (!local || !header) return null;
  // The header's zone, month and year, with the section's day and time.
  const t = issuedFromHeader(`${local[2]} ${local[3]} ${header[1]} Xxx ${header[2]} ${local[1]} ${header[3]}`);
  // Written the 31st, issued the 1st: the month before.
  if (t && t.getTime() > issued.getTime() + 86_400_000) t.setUTCMonth(t.getUTCMonth() - 1);
  return t;
}

/** The section names an update note names. "...New NEAR TERM, SHORT
 *  TERM..." lists them; a free note, "updated aviation discussion", is
 *  searched for them, all but DISCUSSION, which is just a word there. */
function namedIn(note: string, names: readonly string[]): Set<string> {
  const out = new Set<string>();
  const listed = /^\.{3}\s*New\s+(.+?)\s*\.{3}$/i.exec(note);
  if (listed) {
    const parts = listed[1].toUpperCase().split(/\s*,\s*|\s+AND\s+/);
    for (const n of names) if (parts.includes(n)) out.add(n);
    return out;
  }
  for (const n of names) {
    if (n === "DISCUSSION") continue;
    if (new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\b`, "i").test(note)) out.add(n);
  }
  return out;
}

const SECTION_START = /^\.(?!\.)[A-Z]/;

/**
 * Read one AFD. `issued` is the product's issuance time where the API gives
 * it; otherwise it's read from the header. Null when the text isn't one.
 */
export function parseAfd(text: string, issued?: Date | null): Afd | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const nwsAt = lines.findIndex((l) => /^National Weather Service \S/.test(l));
  if (nwsAt < 1) return null;
  const officeName = oneLine(lines[nwsAt].replace(/^National Weather Service/, ""));
  const title = oneLine(lines[nwsAt - 1].replace(/\.{3}.*$/, ""));
  if (!/Discussion$/i.test(title)) return null;
  const office = (/^AFD([A-Z0-9]{3})\s*$/m.exec(text)?.[1]) ?? "";
  const timeLine = lines[nwsAt + 1] ?? "";
  const when = issued ?? issuedFromHeader(timeLine);
  if (!when) return null;
  // Zone, month and year, for a section stamped "27/937 AM.".
  const header = /^\d{3,4} (?:AM|PM) ([A-Z]{3,4}) \w{3} (\w{3}) \d{1,2} (\d{4})/.exec(timeLine);

  let end = lines.findIndex((l, i) => i > nwsAt && l.trim() === "$$");
  if (end < 0) end = lines.length;

  const preamble: string[] = [];
  const sections: Array<Omit<AfdSection, "updated" | "author">> = [];
  /** Each section's lines, as read; made into blocks once all are in. */
  const bodies: string[][] = [];
  let body: string[] | null = null;
  let i = nwsAt + 2;
  while (i < end) {
    const line = lines[i];
    if (SECTION_START.test(line)) {
      // A name can wrap: ".SHORT TERM FORECAST SOUTHWEST ALASKA, THE BERING
      // SEA/ALEUTIANS\n(Days 1 through 3)...". It ends at the dots.
      let head = line.trimEnd();
      let j = i;
      while (!/\.{3}/.test(head) && j + 1 < end && j - i < 2 && lines[j + 1].trim() !== "") {
        head += ` ${lines[++j].trim()}`;
      }
      i = j + 1;
      const dots = /\.{3,}/.exec(head);
      const nameAndPeriod = (dots ? head.slice(1, dots.index) : head.slice(1)).trim();
      const after = dots ? head.slice(dots.index + dots[0].length).trim() : "";
      const np = /^(.*?)(?:\s*\(([^)]*)\)|\s+\/([^/]*)\/)?$/.exec(nameAndPeriod)!;
      let name = oneLine(np[1]);
      if (office && name.startsWith(`${office} `)) name = name.slice(office.length + 1);
      const stamp = after ? sectionStamp(after, header, when) : null;
      body = stamp || !after ? [] : [after];
      bodies.push(body);
      sections.push({ name, title: sectionTitle(name), period: (np[2] ?? np[3])?.trim() || null, written: stamp, blocks: [] });
      continue;
    }
    if (line.trim() === "&&") body = null;
    else if (body) body.push(line);
    else if (sections.length === 0 && line.trim() !== "") preamble.push(line.trim());
    i++;
  }

  // Leading "(period)" and "Issued at ..." lines belong to the heading.
  sections.forEach((s, n) => {
    const body = bodies[n];
    let k = 0;
    for (; k < body.length; k++) {
      const t = body[k].trim();
      if (t === "") continue;
      const period = /^\((.+)\)$/.exec(t);
      const at = /^(?:Issued|Updated) at (.+)$/.exec(t);
      if (period && !s.period) s.period = period[1].trim();
      else if (at) s.written = issuedFromHeader(at[1]) ?? s.written;
      else break;
    }
    s.blocks = blocksOf(body.slice(k));
  });

  const authors = new Map<string, string>();
  for (const l of lines.slice(end + 1)) {
    const m = /^([A-Z][A-Z /]*?)\s*\.{2,}\s*(\S.*?)\s*$/.exec(l);
    if (m) authors.set(m[1], m[2]);
  }

  // Nothing to read: the reader says there's no discussion rather than
  // opening on nothing.
  if (sections.length === 0) return null;
  const note = preamble.length ? oneLine(preamble.join(" ")) : null;
  const updated = note ? namedIn(note, sections.map((s) => s.name)) : new Set<string>();
  return {
    office,
    officeName,
    title,
    issued: when,
    note: note ? note.replace(/^\.{3}\s*|\s*\.{3}$/g, "") : null,
    sections: sections.map((s) => ({ ...s, updated: updated.has(s.name), author: authors.get(s.name) ?? null }))
  };
}

/** A point-table row as a sentence: "Oklahoma City OK: low 39, high 62,
 *  low 40, high 52. Chance of precipitation 0, 0, 10 and 0 percent." */
export function pointRowText(row: PointRow, firstIsLow: boolean | null): string {
  const lead = firstIsLow === null
    ? `temperatures ${andList(row.temps.map(String))}`
    : row.temps.map((t, i) => `${(i % 2 === 0) === firstIsLow ? "low" : "high"} ${t}`).join(", ");
  return `${row.place}: ${lead}. Chance of precipitation ${andList(row.pops.map(String))} percent.`;
}

/** "0, 0, 10 and 0". */
function andList(items: string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : (items[0] ?? "");
}

/** What one Left/Right press reads in a section, in order. */
export function sectionUnits(s: AfdSection): string[] {
  const out: string[] = [];
  for (const b of s.blocks) {
    if (b.kind === "paragraph" || b.kind === "subheading") out.push(b.text);
    else if (b.kind === "list") out.push(...b.items);
    else out.push(...b.rows.map((r) => pointRowText(r, b.firstIsLow)));
  }
  return out;
}
