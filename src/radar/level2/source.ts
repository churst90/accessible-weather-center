/**
 * The public NEXRAD Level II archive (Unidata's bucket on AWS): every
 * volume scan each radar has made since the 1990s, for replaying storms
 * from before the Level III archive begins.
 *
 * Each day's volumes from a radar are under `2011/05/22/KSGF/`, named
 * `KSGF20110522_224348_V03.gz` by the radar and the scan time in UTC; the
 * newest leave off the `.gz`, and the `_MDM` files beside them are the
 * radar's status, not scans. The bucket sends
 * `Access-Control-Allow-Origin: *`, so the web build fetches it directly.
 * NOAA's own copy (noaa-nexrad-level2) refuses listing, so isn't used.
 *
 * A volume is 3 to 11 MB, all of it needed: the lowest tilts the app reads
 * are nearly all of a file's bytes.
 */
import { parseKeys, type ArchiveIO, type ArchivedFile } from "../level3/archive";

export const LEVEL2_BASE = "https://unidata-nexrad-level2.s3.amazonaws.com";

const DAY_MS = 86_400_000;
const MAX_BYTES = 30_000_000;

const pad = (n: number) => String(n).padStart(2, "0");

/** The scan time in a volume's name, or NaN for anything that isn't a volume. */
export function level2Time(key: string): number {
  const m = /\/[A-Z]{4}(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(_V\d{2})?(\.gz)?$/.exec(key);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
}

const defaultIO: ArchiveIO = {
  async text(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`archive answered ${res.status}`);
    return res.text();
  },
  async bytes(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`archive answered ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error("archive file too large");
    return buf;
  }
};

/** A radar's volumes between two times, oldest first. */
export async function listLevel2(site: string, from: number, to: number, io: ArchiveIO = defaultIO): Promise<ArchivedFile[]> {
  const id = site.toUpperCase();
  const out: ArchivedFile[] = [];
  for (let day = Math.floor(from / DAY_MS) * DAY_MS; day <= to; day += DAY_MS) {
    const d = new Date(day);
    const prefix = `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${id}/`;
    let token: string | null = null;
    do {
      const q = `list-type=2&prefix=${encodeURIComponent(prefix)}` + (token ? `&continuation-token=${encodeURIComponent(token)}` : "");
      const page = parseKeys(await io.text(`${LEVEL2_BASE}/?${q}`));
      for (const key of page.keys) {
        const time = level2Time(key);
        if (time >= from && time <= to) out.push({ key, time });
      }
      token = page.next;
    } while (token);
  }
  return out.sort((a, b) => a.time - b.time);
}

export function fetchLevel2(key: string, io: ArchiveIO = defaultIO): Promise<Uint8Array> {
  return io.bytes(`${LEVEL2_BASE}/${key.split("/").map(encodeURIComponent).join("/")}`);
}
