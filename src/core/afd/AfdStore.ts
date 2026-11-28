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
 * The newest Area Forecast Discussion at each office, fetched when asked
 * for. Only the newest is read; the text is fetched again only when the
 * list shows a new one.
 */
export class AfdStore {
  private readonly cache = new Map<string, { checked: number; id: string; afd: Afd }>();

  constructor(private readonly source: AfdSource, private readonly now: () => number = Date.now) {}

  /** Null when the office lists none, or the newest doesn't parse. */
  async latest(office: string): Promise<Afd | null> {
    const hit = this.cache.get(office);
    if (hit && this.now() - hit.checked < AFD_FRESH_MS) return hit.afd;
    const [newest] = await this.source.listProducts("AFD", office);
    if (!newest) return null;
    if (hit && hit.id === newest.id) {
      hit.checked = this.now();
      return hit.afd;
    }
    const afd = parseAfd(await this.source.getProductText(newest.id), newest.issued);
    if (afd) this.cache.set(office, { checked: this.now(), id: newest.id, afd });
    return afd;
  }
}
