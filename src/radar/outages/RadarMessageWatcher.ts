import { messageIsFor, parseRadarMessage, type RadarMessage } from "./radarMessages";

/**
 * The Weather Service's notices about the radars the app watches
 * (radarMessages.ts), from the FTM products on api.weather.gov.
 *
 * The list is asked for at most every LIST_EVERY_MS and each notice read
 * once; notices from more than KEEP_MS ago are never read, and a few a day
 * come from the whole country, so reading each is cheap. `news` hands over
 * what's new for the radars being watched: for a radar just watched, only
 * its latest notice, and only when it says the radar is down, since that's
 * how it is now; after that, each new notice that it's down or back. Other
 * notices, a test or a changed rain estimate, aren't told. Nothing is told
 * until a list has been read, so going offline at startup never turns into
 * a catch-up later.
 */

export interface RadarMessageSource {
  listProducts(type: string): Promise<Array<{ id: string; issued: Date | null }>>;
  getProductText(id: string): Promise<string>;
}

export const LIST_EVERY_MS = 5 * 60_000;
/** How far back a notice still says how a radar is. */
export const KEEP_MS = 12 * 60 * 60_000;
/** A notice new to us but sent longer ago than this is no longer news. */
const NEWS_MS = 2 * 60 * 60_000;
/** Texts read at most per look. */
const READ_PER_LOOK = 25;

export class RadarMessageWatcher {
  private readonly messages = new Map<string, RadarMessage>();
  private readonly read = new Set<string>();
  private readonly told = new Set<string>();
  private readonly seen = new Set<string>();
  private loaded = false;
  private listedAt = -Infinity;
  private looking: Promise<void> | null = null;

  constructor(private readonly source: RadarMessageSource, private readonly clock: () => number = Date.now) {}

  /** Reads the notices not yet read, at most every LIST_EVERY_MS. Never throws. */
  refresh(): Promise<void> {
    if (this.looking) return this.looking;
    if (this.clock() - this.listedAt < LIST_EVERY_MS) return Promise.resolve();
    this.listedAt = this.clock();
    this.looking = this.look().catch(() => {}).finally(() => { this.looking = null; });
    return this.looking;
  }

  private async look(): Promise<void> {
    const now = this.clock();
    const list = await this.source.listProducts("FTM");
    let reads = 0;
    for (const p of list) {
      if (reads >= READ_PER_LOOK) break;
      if (p.issued && now - p.issued.getTime() > KEEP_MS) break;
      if (this.read.has(p.id)) continue;
      reads++;
      let text: string;
      try {
        text = await this.source.getProductText(p.id);
      } catch {
        continue;
      }
      this.read.add(p.id);
      const msg = parseRadarMessage(p.id, text, p.issued ?? new Date(now));
      if (msg && !msg.terminal) this.messages.set(p.id, msg);
    }
    for (const [id, m] of this.messages) if (now - m.issued.getTime() > KEEP_MS) this.messages.delete(id);
    this.loaded = true;
  }

  /** The notices about one radar, oldest first. */
  private about(site: string): RadarMessage[] {
    return [...this.messages.values()].filter((m) => messageIsFor(m, site)).sort((a, b) => a.issued.getTime() - b.issued.getTime());
  }

  /** The newest notice about this radar from the last KEEP_MS, if any. */
  latest(site: string): RadarMessage | null {
    return this.about(site).at(-1) ?? null;
  }

  /** What's new about these radars ("KPAH"), each notice once, oldest first. */
  news(sites: readonly string[]): Array<{ site: string; message: RadarMessage }> {
    if (!this.loaded) return [];
    const now = this.clock();
    const out: Array<{ site: string; message: RadarMessage }> = [];
    for (const raw of sites) {
      const site = raw.toUpperCase();
      const about = this.about(site);
      if (!this.seen.has(site)) {
        this.seen.add(site);
        for (const m of about) this.told.add(m.id);
        const last = about.at(-1);
        if (last?.state === "down") out.push({ site, message: last });
        continue;
      }
      for (const m of about) {
        if (this.told.has(m.id)) continue;
        this.told.add(m.id);
        if (m.state !== "note" && now - m.issued.getTime() <= NEWS_MS) out.push({ site, message: m });
      }
    }
    return out.sort((a, b) => a.message.issued.getTime() - b.message.issued.getTime());
  }

  /** A radar no longer watched is, when watched again, as if new. */
  forget(site: string): void {
    this.seen.delete(site.toUpperCase());
  }
}
