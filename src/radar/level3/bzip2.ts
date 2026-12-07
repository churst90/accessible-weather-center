/**
 * Undoes bzip2, which the radar uses inside its digital picture products
 * (reflectivity, velocity, correlation coefficient): everything after the
 * product description block is one bzip2 stream.
 *
 * Our own, as Node has no bzip2 and the products are small. The steps, from
 * the bzip2 format: per block, Huffman-coded symbols in groups of 50, each
 * group with one of up to six tables; move-to-front with runs of the front
 * byte written in base 2 (RUNA, RUNB); the Burrows-Wheeler transform undone
 * from the original row; then runs of four or more bytes, written as four
 * and a count, expanded. Each block's CRC and the stream's are checked.
 * Anything after the last stream (padding) is left alone.
 *
 * Nothing here throws on bad input: a stream that can't be read is a null.
 */

const BLOCK_MAGIC_HI = 0x314159;
const BLOCK_MAGIC_LO = 0x265359;
const END_MAGIC_HI = 0x177245;
const END_MAGIC_LO = 0x385090;
const MAX_GROUPS = 6;
const GROUP_SIZE = 50;
const MAX_CODE_LEN = 20;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 24;
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    t[i] = c >>> 0;
  }
  return t;
})();

class Bad extends Error {}

class Bits {
  private at = 0;
  private buf = 0;
  private count = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  /** The next `n` bits, most significant first; n up to 24. */
  read(n: number): number {
    while (this.count < n) {
      if (this.at >= this.bytes.length) throw new Bad();
      this.buf = ((this.buf << 8) | this.bytes[this.at++]) & 0xffffffff;
      this.count += 8;
    }
    this.count -= n;
    return (this.buf >>> this.count) & ((1 << n) - 1);
  }

  bit(): number {
    return this.read(1);
  }

  /** Back to a byte boundary, as a new stream starts on one. */
  align(): void {
    this.count -= this.count % 8;
  }

  /** Whether another stream follows, after `align`: "BZh" next. */
  get anotherStream(): boolean {
    const i = this.at - this.count / 8;
    return this.bytes[i] === 0x42 && this.bytes[i + 1] === 0x5a && this.bytes[i + 2] === 0x68;
  }
}

/** A canonical Huffman table: codes ordered by length, then by symbol. */
interface Table {
  firstCode: Int32Array;
  firstIndex: Int32Array;
  count: Int32Array;
  symbols: Uint16Array;
}

function table(lengths: Uint8Array): Table {
  const count = new Int32Array(MAX_CODE_LEN + 1);
  for (const l of lengths) count[l]++;
  const firstCode = new Int32Array(MAX_CODE_LEN + 1);
  const firstIndex = new Int32Array(MAX_CODE_LEN + 1);
  let code = 0;
  let index = 0;
  for (let len = 1; len <= MAX_CODE_LEN; len++) {
    firstCode[len] = code;
    firstIndex[len] = index;
    code = (code + count[len]) << 1;
    index += count[len];
  }
  const symbols = new Uint16Array(lengths.length);
  const next = firstIndex.slice();
  for (let s = 0; s < lengths.length; s++) symbols[next[lengths[s]]++] = s;
  return { firstCode, firstIndex, count, symbols };
}

function decodeSymbol(bits: Bits, t: Table): number {
  let code = 0;
  for (let len = 1; len <= MAX_CODE_LEN; len++) {
    code = (code << 1) | bits.bit();
    const i = code - t.firstCode[len];
    if (i < t.count[len]) return t.symbols[t.firstIndex[len] + i];
  }
  throw new Bad();
}

/** One block, appended to `out`. Returns its CRC as read from the stream. */
function readBlock(bits: Bits, maxBlock: number, out: number[]): number {
  const storedCrc = ((bits.read(16) << 16) | bits.read(16)) >>> 0;
  if (bits.bit()) throw new Bad(); // randomised blocks: not written since bzip2 0.9.5
  const origPtr = bits.read(24);

  // The bytes in use, as 16 ranges of 16.
  const used: number[] = [];
  const ranges = bits.read(16);
  for (let r = 0; r < 16; r++) {
    if (!(ranges & (0x8000 >> r))) continue;
    const these = bits.read(16);
    for (let b = 0; b < 16; b++) if (these & (0x8000 >> b)) used.push(r * 16 + b);
  }
  if (used.length === 0) throw new Bad();
  const alphaSize = used.length + 2;

  const groups = bits.read(3);
  if (groups < 2 || groups > MAX_GROUPS) throw new Bad();
  const selectorCount = bits.read(15);
  if (selectorCount < 1) throw new Bad();
  const order = Array.from({ length: groups }, (_, i) => i);
  const selectors = new Uint8Array(selectorCount);
  for (let i = 0; i < selectorCount; i++) {
    let j = 0;
    while (bits.bit()) if (++j >= groups) throw new Bad();
    const g = order[j];
    order.splice(j, 1);
    order.unshift(g);
    selectors[i] = g;
  }

  const tables: Table[] = [];
  for (let g = 0; g < groups; g++) {
    const lengths = new Uint8Array(alphaSize);
    let len = bits.read(5);
    for (let s = 0; s < alphaSize; s++) {
      for (;;) {
        if (len < 1 || len > MAX_CODE_LEN) throw new Bad();
        if (!bits.bit()) break;
        len += bits.bit() ? -1 : 1;
      }
      lengths[s] = len;
    }
    tables.push(table(lengths));
  }

  // Huffman, then move-to-front and the runs of the front byte.
  const mtf = used.slice();
  const block = new Uint8Array(maxBlock);
  let n = 0;
  let run = 0;
  let runWeight = 1;
  const eob = alphaSize - 1;
  for (let sel = 0, left = 0, t = tables[0]; ; left--) {
    if (left === 0) {
      if (sel >= selectorCount) throw new Bad();
      t = tables[selectors[sel++]];
      left = GROUP_SIZE;
    }
    const sym = decodeSymbol(bits, t);
    if (sym <= 1) {
      run += (sym + 1) * runWeight;
      runWeight <<= 1;
      if (run > maxBlock) throw new Bad();
      continue;
    }
    if (run > 0) {
      if (n + run > maxBlock) throw new Bad();
      block.fill(mtf[0], n, n + run);
      n += run;
      run = 0;
      runWeight = 1;
    }
    if (sym === eob) break;
    const i = sym - 1;
    const b = mtf[i];
    mtf.splice(i, 1);
    mtf.unshift(b);
    if (n >= maxBlock) throw new Bad();
    block[n++] = b;
  }
  if (origPtr >= n) throw new Bad();

  // Undo the Burrows-Wheeler transform.
  const start = new Int32Array(256);
  for (let i = 0; i < n; i++) start[block[i]]++;
  for (let c = 0, sum = 0; c < 256; c++) {
    const k = start[c];
    start[c] = sum;
    sum += k;
  }
  const next = new Uint32Array(n);
  for (let i = 0; i < n; i++) next[start[block[i]]++] = i;

  // And the runs of four, checking the block's CRC as the bytes come.
  let crc = 0xffffffff;
  const put = (b: number) => {
    out.push(b);
    crc = (crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ b) & 0xff];
  };
  let p = next[origPtr];
  let last = -1;
  let same = 0;
  for (let k = 0; k < n; k++) {
    const b = block[p];
    p = next[p];
    if (same === 4) {
      for (let r = 0; r < b; r++) put(last);
      same = 0;
      last = -1;
      continue;
    }
    if (b === last) same++;
    else {
      last = b;
      same = 1;
    }
    put(b);
  }
  if (((~crc) >>> 0) !== storedCrc) throw new Bad();
  return storedCrc;
}

/** The bytes a bzip2 stream (or several, back to back) holds, or null. */
export function bunzip2(data: Uint8Array): Uint8Array | null {
  try {
    const bits = new Bits(data);
    const out: number[] = [];
    do {
      // "BZh" and the block size in hundreds of kilobytes.
      if (bits.read(8) !== 0x42 || bits.read(8) !== 0x5a || bits.read(8) !== 0x68) throw new Bad();
      const level = bits.read(8) - 0x30;
      if (level < 1 || level > 9) throw new Bad();
      let streamCrc = 0;
      for (;;) {
        const hi = bits.read(24);
        const lo = bits.read(24);
        if (hi === END_MAGIC_HI && lo === END_MAGIC_LO) {
          const stored = ((bits.read(16) << 16) | bits.read(16)) >>> 0;
          if (stored !== streamCrc) throw new Bad();
          break;
        }
        if (hi !== BLOCK_MAGIC_HI || lo !== BLOCK_MAGIC_LO) throw new Bad();
        const crc = readBlock(bits, level * 100_000, out);
        streamCrc = (((streamCrc << 1) | (streamCrc >>> 31)) ^ crc) >>> 0;
      }
      bits.align();
    } while (bits.anotherStream);
    return Uint8Array.from(out);
  } catch (err) {
    if (err instanceof Bad) return null;
    throw err;
  }
}
