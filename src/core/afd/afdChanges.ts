import { sectionUnits, type Afd, type AfdSection } from "./afd";

/**
 * What changed since the office's previous discussion, section by section.
 *
 * Sighted readers re-skim a new issue to find the new thinking; this says
 * it. It's worked out from the two texts, not taken from the office's own
 * update note, which most offices don't write and which names only the
 * section the update was for: an aviation update often changes the
 * watches section too, as an advisory ends.
 *
 * A section is the same when every paragraph, item and table row reads the
 * same. Nothing is summarised: the reader still reads the forecaster's words.
 */

export type SectionChange = "changed" | "new" | "same";

export interface AfdChanges {
  /** When the previous issue went out. */
  since: Date;
  /** One per section of the newer discussion, in its order. */
  sections: SectionChange[];
  /** Titles of the sections the previous issue had and this one doesn't. */
  dropped: string[];
}

/** Names compared loosely: Anchorage writes "SOUTHWEST ALASKA/BERING
 *  SEA/ALEUTIANS" in one issue and "SOUTHWEST ALASKA, THE BERING
 *  SEA/ALEUTIANS" in the next. */
function nameKey(name: string): string {
  return name
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w && w !== "THE" && w !== "AND")
    .join(" ");
}

const textOf = (s: AfdSection) => sectionUnits(s).join("\n");

export function afdChanges(afd: Afd, prev: Afd): AfdChanges {
  // Same-named sections pair in order, the first with the first.
  const before = new Map<string, AfdSection[]>();
  for (const p of prev.sections) {
    const k = nameKey(p.name);
    before.set(k, [...(before.get(k) ?? []), p]);
  }
  const used = new Set<AfdSection>();
  const byName = afd.sections.map((s): SectionChange | null => {
    const p = before.get(nameKey(s.name))?.shift();
    if (!p) return null;
    used.add(p);
    return textOf(p) === textOf(s) ? "same" : "changed";
  });
  // A section under a new name with an old one's words was moved, not
  // written: Honolulu's update turns its DISCUSSION into PREV DISCUSSION.
  const sections = byName.map((c, i): SectionChange => {
    if (c) return c;
    const t = textOf(afd.sections[i]);
    const moved = prev.sections.find((p) => !used.has(p) && textOf(p) === t);
    if (!moved) return "new";
    used.add(moved);
    return "same";
  });
  return { since: prev.issued, sections, dropped: prev.sections.filter((p) => !used.has(p)).map((p) => p.title) };
}
