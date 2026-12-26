import { issuedFromHeader, zTime } from "../discussions/discussion";

/**
 * The Storm Prediction Center's written outlooks: storms (SWO) and fire
 * weather (FWD), as the forecaster wrote them. Only the line wrapping, the
 * header and the sign-off are taken out; nothing is reworded.
 *
 * The body is blocks between blank lines. A headline is a block of its own
 * between two sets of three dots. A heading is written the same way, with
 * its text on the next line, and is kept as the start of that text.
 */
export interface OutlookText {
  issued: Date;
  /** The 12Z end of the day it's for. */
  expires: Date;
  paragraphs: string[];
}

const SIGNATURE = /^\.\.[^.].*\.\.\s*\d{1,2}\/\d{1,2}\/\d{4}$/;
const POINTER = /^\.{3}please see .*\.{3}$/i;
const PREVIOUS = /^\.PREV(?:IOUS)? DISCUSSION\.{3}\s*(?:\/\s*ISSUED\s+(.+?)\s*\/)?$/i;
const HEADING = /^\.{3}(.+?)\.{3}(?=\s|$)/;

const fold = (s: string) => s.replace(/\s+/g, " ").trim();
const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

export function parseOutlookText(text: string): OutlookText | null {
  const body = text.replace(/\r/g, "");
  const issued = issuedFromHeader(body);
  const valid = /^Valid (\d{6}Z) - (\d{6}Z)[ \t]*$/im.exec(body);
  const expires = issued && valid ? zTime(valid[2], issued) : null;
  if (!issued || !valid || !expires) return null;

  const paragraphs: string[] = [];
  let heading = "";
  for (const raw of body.slice(valid.index + valid[0].length).split("$$")[0].split(/\n[ \t]*\n/)) {
    const block = fold(raw.split("\n").filter((l) => !SIGNATURE.test(l.trim()) && l.trim() !== "&&").join("\n"));
    if (!block || POINTER.test(block)) continue;
    const previous = PREVIOUS.exec(block);
    if (previous) {
      paragraphs.push(stop(`Previous discussion${previous[1] ? `, issued ${previous[1]}` : ""}`));
      continue;
    }
    const h = HEADING.exec(block);
    const rest = h ? block.slice(h[0].length).trim() : block;
    // A heading left on its own belongs to the block after it. A headline,
    // in capitals, stands by itself.
    if (h && !rest && /[a-z]/.test(h[1])) {
      if (heading) paragraphs.push(stop(heading));
      heading = h[1].trim();
      continue;
    }
    const start = h ? h[1].trim() : heading;
    if (h && heading) paragraphs.push(stop(heading));
    heading = "";
    paragraphs.push([start && stop(start), rest].filter(Boolean).join(" "));
  }
  if (heading) paragraphs.push(stop(heading));
  return paragraphs.length > 0 ? { issued, expires, paragraphs } : null;
}
