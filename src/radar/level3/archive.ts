/**
 * The public NEXRAD Level III archive (Unidata's bucket on AWS), for
 * replaying past storms.
 *
 * Each file is named `PAH_N0U_2021_12_11_03_29_39`: the radar without its
 * leading letter, the product, and the scan time in UTC. Listing a prefix
 * one hour long gives that hour's files. The bucket sends
 * `Access-Control-Allow-Origin: *`, so the web build fetches it directly,
 * as the app does.
 *
 * It holds 2020 onward. From 2022 it keeps the super-resolution pictures
 * (N0B, N0G) in place of N0Q and N0U, and no longer has the tornado
 * signatures (NTV), hail (NHI) or storm structure (NSS).
 */
import type { Level3Name } from "./fetch";

export const ARCHIVE_BASE = "https://unidata-nexrad-level3.s3.amazonaws.com";

/** Super-resolution reflectivity (N0B to N3B) and velocity (N0G, N1G), kept from 2022 in place of N0Q to N3Q, N0U and N1U. */
export type ArchiveProduct = Level3Name | "N0B" | "N1B" | "N2B" | "N3B" | "N0G" | "N1G";

export interface ArchivedFile {
  key: string;
  /** The scan time in the name, UTC. */
  time: number;
}

export interface ArchiveIO {
  text(url: string): Promise<string>;
  bytes(url: string): Promise<Uint8Array>;
}

const HOUR_MS = 3_600_000;
const MAX_BYTES = 1_000_000;

const pad = (n: number) => String(n).padStart(2, "0");

/** "PAH" for KPAH. */
export const archiveSite = (site: string) => site.toUpperCase().slice(-3);

function hourPrefix(site: string, product: ArchiveProduct, t: number): string {
  const d = new Date(t);
  return `${archiveSite(site)}_${product}_${d.getUTCFullYear()}_${pad(d.getUTCMonth() + 1)}_${pad(d.getUTCDate())}_${pad(d.getUTCHours())}`;
}

/** The scan time in a file's name, or NaN. */
export function keyTime(key: string): number {
  const m = /_(\d{4})_(\d{2})_(\d{2})_(\d{2})_(\d{2})_(\d{2})$/.exec(key);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
}

/** The keys in a ListObjectsV2 answer, and its continuation token if it was cut short. */
export function parseKeys(xml: string): { keys: string[]; next: string | null } {
  const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]);
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const next = truncated ? /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null : null;
  return { keys, next };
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

/** A product's files from one radar between two times, oldest first. */
export async function listArchive(
  site: string,
  product: ArchiveProduct,
  from: number,
  to: number,
  io: ArchiveIO = defaultIO
): Promise<ArchivedFile[]> {
  const out: ArchivedFile[] = [];
  for (let h = Math.floor(from / HOUR_MS) * HOUR_MS; h <= to; h += HOUR_MS) {
    let token: string | null = null;
    do {
      const q = `list-type=2&prefix=${encodeURIComponent(hourPrefix(site, product, h))}` +
        (token ? `&continuation-token=${encodeURIComponent(token)}` : "");
      const page = parseKeys(await io.text(`${ARCHIVE_BASE}/?${q}`));
      for (const key of page.keys) {
        const time = keyTime(key);
        if (time >= from && time <= to) out.push({ key, time });
      }
      token = page.next;
    } while (token);
  }
  return out.sort((a, b) => a.time - b.time);
}

export function fetchArchived(key: string, io: ArchiveIO = defaultIO): Promise<Uint8Array> {
  return io.bytes(`${ARCHIVE_BASE}/${encodeURIComponent(key)}`);
}
