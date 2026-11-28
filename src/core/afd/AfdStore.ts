import { parseAfd, type Afd } from "./afd";

/** What the store reads from: WeatherService. */
export interface AfdSource {
  listProducts(type: string, location: string): Promise<Array<{ id: string; issued: Date | null }>>;
  getProductText(id: string): Promise<string>;
}

/** How long one office's newest AFD is trusted before the list is asked
 *  again. Offices issue every few hours; a reader opened twice in a minute
 *  shouldn't fetch twice. */
export const AFD_FRESH_MS = 5 * 60_000;

/**
 * The newest Area Forecast Discussion at each office, and the one before it,
 * fetched when asked for. The text is fetched again only when the list
 * shows a new one, and when it does the old newest is the new previous.
 */
export class AfdStore {
  private readonly cache = new Map<string, {
    checked: number;
    id: string;
    afd: Afd;
    prevId: string | null;
    prevIssued: Date | null;
    /** Undefined until asked for; null when it doesn't parse. */
    prev?: Afd | null;
  }>();

  constructor(private readonly source: AfdSource, private readonly now: () => number = Date.now) {}

  /** Null when the office lists none, or the newest doesn't parse. */
  async latest(office: string): Promise<Afd | null> {
    const hit = this.cache.get(office);
    if (hit && this.now() - hit.checked < AFD_FRESH_MS) return hit.afd;
    const [newest, second] = await this.source.listProducts("AFD", office);
    if (!newest) return null;
    if (hit && hit.id === newest.id) {
      hit.checked = this.now();
      return hit.afd;
    }
    const afd = parseAfd(await this.source.getProductText(newest.id), newest.issued);
    if (afd) {
      this.cache.set(office, {
        checked: this.now(),
        id: newest.id,
        afd,
        prevId: second?.id ?? null,
        prevIssued: second?.issued ?? null,
        prev: hit && second && hit.id === second.id ? hit.afd : undefined
      });
    }
    return afd;
  }

  /** The issue before the newest, to say what changed. Null when there is
   *  none, or it doesn't parse, or it isn't older. */
  async previous(office: string): Promise<Afd | null> {
    if (!(await this.latest(office))) return null;
    const e = this.cache.get(office)!;
    if (!e.prevId) return null;
    if (e.prev === undefined) {
      const p = parseAfd(await this.source.getProductText(e.prevId), e.prevIssued);
      e.prev = p && p.issued.getTime() < e.afd.issued.getTime() ? p : null;
    }
    return e.prev;
  }
}
