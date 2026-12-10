/**
 * Unfolds Level II velocity. The radar can tell speeds only up to its
 * Nyquist velocity, Vn: anything faster folds over, so 70 knots away with Vn
 * at 51 reads as 32 toward. A tornado's sides are often past it. Level III's
 * velocity comes unfolded by the radar's own processing; Level II's doesn't.
 *
 * The way it's undone is region-based, as Py-ART's `dealias_region_based`:
 * 1. Each box is put in one of SPLITS bands across -Vn to Vn by its speed,
 *    and neighbouring boxes in the same band, along the radial or across to
 *    the next radial, make a region. Inside a region nothing folds.
 * 2. Neighbouring regions are joined, the pair with the longest shared
 *    boundary first. The smaller is shifted by the whole number of folds,
 *    2Vn each, that best matches the speeds across the boundary, so a
 *    folded patch is lifted back to its surroundings.
 * 3. Each joined whole whose mean is still past Vn is shifted back by folds
 *    to within it, so a sweep is centred near still air, not a fold away.
 *
 * A long boundary outvotes a short one, which is why a couplet's folded
 * side, ringed by the inbound winds feeding it, comes back inbound though it
 * also touches the outbound side.
 *
 * The unfolded speeds go into a fresh table of 254 levels from the lowest to
 * the highest, a knot or so apart, so the field reads as any other.
 */
import type { RadialField } from "../level3/radial";

/** Bands across the Nyquist interval. */
const SPLITS = 3;
/** Radials this close to touching, as a share of their width, are neighbours. */
const TOUCH = 0.6;
/** The finest step of the new table, in knots: Level II's own half a metre a second. */
const FINEST_KT = 0.97;

/** The velocity with its folds undone. As given if there's nothing to unfold. */
export function dealias(field: RadialField, nyquistKt: number): RadialField {
  const R = field.starts.length;
  const B = field.bins;
  if (!(nyquistKt > 0) || R === 0 || B === 0) return field;
  const fold = 2 * nyquistKt;
  const n = R * B;
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) v[i] = field.values[field.levels[i]];

  const touches = (a: number, b: number) => {
    const gap = (((field.starts[b] - (field.starts[a] + field.widths[a])) % 360) + 540) % 360 - 180;
    return Math.abs(gap) < TOUCH * field.widths[a];
  };
  const nextRadial = new Int32Array(R).fill(-1);
  for (let r = 0; r < R; r++) {
    const s = (r + 1) % R;
    if (s !== r && touches(r, s)) nextRadial[r] = s;
  }

  // 1. Regions.
  const band = (x: number) => Math.max(0, Math.min(SPLITS - 1, Math.floor(((x + nyquistKt) / fold) * SPLITS)));
  const region = new Int32Array(n).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (region[i] >= 0 || Number.isNaN(v[i])) continue;
    const id = sizes.length;
    const b = band(v[i]);
    let size = 0;
    region[i] = id;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      size++;
      const r = Math.floor(j / B);
      const k = j - r * B;
      const prevR = r > 0 && nextRadial[r - 1] === r ? r - 1 : r === 0 && nextRadial[R - 1] === 0 ? R - 1 : -1;
      const around = [k > 0 ? j - 1 : -1, k < B - 1 ? j + 1 : -1, nextRadial[r] >= 0 ? nextRadial[r] * B + k : -1, prevR >= 0 ? prevR * B + k : -1];
      for (const m of around) {
        if (m < 0 || region[m] >= 0 || Number.isNaN(v[m]) || band(v[m]) !== b) continue;
        region[m] = id;
        stack.push(m);
      }
    }
    sizes.push(size);
  }
  const count = sizes.length;
  if (count < 2) return field;

  // Each pair of neighbouring regions: the summed difference across their boundary, and its length.
  const edges: Array<Map<number, { sum: number; n: number }>> = Array.from({ length: count }, () => new Map());
  const meet = (a: number, b: number) => {
    const ra = region[a];
    const rb = region[b];
    if (ra < 0 || rb < 0 || ra === rb) return;
    const d = v[a] - v[b];
    const e = edges[ra].get(rb);
    if (e) {
      e.sum += d;
      e.n++;
    } else edges[ra].set(rb, { sum: d, n: 1 });
    const f = edges[rb].get(ra);
    if (f) {
      f.sum -= d;
      f.n++;
    } else edges[rb].set(ra, { sum: -d, n: 1 });
  };
  for (let r = 0; r < R; r++) {
    const s = nextRadial[r];
    for (let k = 0; k < B; k++) {
      const j = r * B + k;
      if (k < B - 1) meet(j, j + 1);
      if (s >= 0) meet(j, s * B + k);
    }
  }

  // 2. Joining, the longest boundary first. Each region's folds are kept relative to the one it joined.
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const folds = new Int32Array(count);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    // Folds to the root, then the path pointed straight at it.
    let total = 0;
    for (let y = x; y !== root; y = parent[y]) total += folds[y];
    for (let y = x; y !== root; ) {
      const up = parent[y];
      const own = folds[y];
      folds[y] = total;
      parent[y] = root;
      total -= own;
      y = up;
    }
    return root;
  };
  const heap = new Heap();
  for (let a = 0; a < count; a++) for (const [b, e] of edges[a]) if (a < b) heap.push(e.n, a, b);
  while (heap.size) {
    const [n0, a, b] = heap.pop();
    if (parent[a] !== a || parent[b] !== b) continue;
    const e = edges[a].get(b);
    if (!e || e.n !== n0) continue;
    // Big keeps its folds; small is shifted by k folds to meet it.
    const [big, small, sum] = sizes[a] >= sizes[b] ? [a, b, e.sum] : [b, a, -e.sum];
    const k = Math.round(sum / e.n / fold);
    parent[small] = big;
    folds[small] = k;
    sizes[big] += sizes[small];
    edges[big].delete(small);
    for (const [c, f] of edges[small]) {
      if (c === big) continue;
      const moved = { sum: f.sum + f.n * k * fold, n: f.n };
      const back = edges[c];
      back.delete(small);
      const had = edges[big].get(c);
      if (had) {
        had.sum += moved.sum;
        had.n += moved.n;
        back.get(big)!.sum -= moved.sum;
        back.get(big)!.n += moved.n;
      } else {
        edges[big].set(c, moved);
        back.set(big, { sum: -moved.sum, n: moved.n });
      }
      heap.push(edges[big].get(c)!.n, Math.min(big, c), Math.max(big, c));
    }
    edges[small] = new Map();
  }

  // 3. Unfolded, each whole centred within a fold of still air.
  const out = new Float32Array(n).fill(NaN);
  const mean = new Map<number, { sum: number; n: number }>();
  for (let i = 0; i < n; i++) {
    if (region[i] < 0) continue;
    const root = find(region[i]);
    out[i] = v[i] + folds[region[i]] * fold;
    const m = mean.get(root) ?? { sum: 0, n: 0 };
    m.sum += out[i];
    m.n++;
    mean.set(root, m);
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (region[i] < 0) continue;
    const m = mean.get(find(region[i]))!;
    out[i] -= Math.round(m.sum / m.n / fold) * fold;
    lo = Math.min(lo, out[i]);
    hi = Math.max(hi, out[i]);
  }

  const step = Math.max(FINEST_KT, (hi - lo) / 253);
  const values = new Float32Array(256).fill(NaN);
  for (let l = 2; l < 256; l++) values[l] = lo + (l - 2) * step;
  const levels = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    levels[i] = region[i] < 0 ? field.levels[i] : Math.min(255, 2 + Math.round((out[i] - lo) / step));
  }
  return { ...field, levels, values };
}

/** Largest first, by boundary length. */
class Heap {
  private readonly items: Array<[number, number, number]> = [];

  get size(): number {
    return this.items.length;
  }

  push(n: number, a: number, b: number): void {
    const items = this.items;
    items.push([n, a, b]);
    let i = items.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (items[up][0] >= items[i][0]) break;
      [items[up], items[i]] = [items[i], items[up]];
      i = up;
    }
  }

  pop(): [number, number, number] {
    const items = this.items;
    const top = items[0];
    const last = items.pop()!;
    if (items.length) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let big = i;
        if (l < items.length && items[l][0] > items[big][0]) big = l;
        if (r < items.length && items[r][0] > items[big][0]) big = r;
        if (big === i) break;
        [items[big], items[i]] = [items[i], items[big]];
        i = big;
      }
    }
    return top;
  }
}
