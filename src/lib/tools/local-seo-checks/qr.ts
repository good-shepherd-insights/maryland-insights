/**
 * A small QR code encoder (ISO/IEC 18004, model 2), so a tool can draw a link as a QR code in the
 * browser without a third-party package. Byte mode, error correction level M (about 15% of the
 * symbol can be damaged and still read), versions 1 to 20 (up to 666 bytes), best mask chosen by
 * the standard penalty rules. Pure: no DOM, so it runs in scripts and tests alike.
 *
 *   const code = encodeQr("https://example.com/");   // null when the text is too long
 *   const d = code && qrPath(code);                    // SVG path data, one unit per module
 */

export type QrCode = {
  version: number;
  mask: number;
  /** Modules per side (without the quiet zone). */
  size: number;
  /** modules[y][x]: true is dark. */
  modules: boolean[][];
};

/** Level M error-correction blocks per version: [count, data codewords per block] groups. */
const BLOCKS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [],
  [[1, 16]], [[1, 28]], [[1, 44]], [[2, 32]], [[2, 43]],
  [[4, 27]], [[4, 31]], [[2, 38], [2, 39]], [[3, 36], [2, 37]], [[4, 43], [1, 44]],
  [[1, 50], [4, 51]], [[6, 36], [2, 37]], [[8, 37], [1, 38]], [[4, 40], [5, 41]], [[5, 41], [5, 42]],
  [[7, 45], [3, 46]], [[10, 46], [1, 47]], [[9, 43], [4, 44]], [[3, 44], [11, 45]], [[3, 41], [13, 42]],
];
/** Error-correction codewords per block at level M, by version. */
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
export const QR_MAX_VERSION = 20;
/** Format bits for level M. */
const LEVEL_M = 0;

/* ---------- Reed-Solomon over GF(256) with the QR polynomial 0x11D ---------- */

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function rsDivisor(degree: number): number[] {
  const out = new Array<number>(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      out[j] = gfMul(out[j], root);
      if (j + 1 < degree) out[j] ^= out[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return out;
}

function rsRemainder(data: readonly number[], divisor: readonly number[]): number[] {
  const out = new Array<number>(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ (out.shift() as number);
    out.push(0);
    divisor.forEach((d, i) => (out[i] ^= gfMul(d, factor)));
  }
  return out;
}

/* ---------- data codewords ---------- */

const dataCapacity = (version: number) => BLOCKS[version].reduce((n, [count, len]) => n + count * len, 0);
const countBits = (version: number) => (version <= 9 ? 8 : 16);

/** Smallest version whose level M byte-mode capacity holds `length` bytes, or null. */
export function versionFor(length: number): number | null {
  for (let v = 1; v <= QR_MAX_VERSION; v++) if (4 + countBits(v) + 8 * length <= dataCapacity(v) * 8) return v;
  return null;
}

function dataCodewords(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBits(version));
  bytes.forEach((b) => push(b, 8));
  const capacity = dataCapacity(version) * 8;
  push(0, Math.min(4, capacity - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((n, b) => (n << 1) | b, 0));
  for (let pad = 0xec; out.length < capacity / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

function interleave(data: readonly number[], version: number): number[] {
  const blocks: number[][] = [];
  let at = 0;
  for (const [count, len] of BLOCKS[version]) {
    for (let i = 0; i < count; i++) {
      blocks.push(data.slice(at, at + len));
      at += len;
    }
  }
  const divisor = rsDivisor(ECC_PER_BLOCK[version]);
  const ecc = blocks.map((b) => rsRemainder(b, divisor));
  const out: number[] = [];
  const longest = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < longest; i++) blocks.forEach((b) => i < b.length && out.push(b[i]));
  for (let i = 0; i < ECC_PER_BLOCK[version]; i++) ecc.forEach((e) => out.push(e[i]));
  return out;
}

/* ---------- the symbol ---------- */

function alignmentCenters(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const out = [6];
  for (let pos = size - 7; out.length < count; pos -= step) out.splice(1, 0, pos);
  return out;
}

const bit = (value: number, i: number) => ((value >>> i) & 1) !== 0;

const MASKS: ReadonlyArray<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

class Symbol {
  readonly size: number;
  readonly dark: boolean[][];
  readonly fixed: boolean[][];

  constructor(readonly version: number) {
    this.size = version * 4 + 17;
    this.dark = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.fixed = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.drawPatterns();
  }

  private set(x: number, y: number, dark: boolean) {
    this.dark[y][x] = dark;
    this.fixed[y][x] = true;
  }

  private drawPatterns() {
    const { size } = this;
    for (let i = 0; i < size; i++) {
      this.set(6, i, i % 2 === 0);
      this.set(i, 6, i % 2 === 0);
    }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          if (x >= 0 && x < size && y >= 0 && y < size) this.set(x, y, d !== 2 && d !== 4);
        }
      }
    }
    const centers = alignmentCenters(this.version);
    const last = centers.length - 1;
    centers.forEach((cx, i) =>
      centers.forEach((cy, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }),
    );
    this.drawFormat(0);
    this.drawVersion();
  }

  drawFormat(mask: number) {
    const { size } = this;
    const data = (LEVEL_M << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) this.set(8, i, bit(bits, i));
    this.set(8, 7, bit(bits, 6));
    this.set(8, 8, bit(bits, 7));
    this.set(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i++) this.set(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) this.set(8, size - 15 + i, bit(bits, i));
    this.set(8, size - 8, true);
  }

  private drawVersion() {
    if (this.version < 7) return;
    let rem = this.version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (this.version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.set(a, b, bit(bits, i));
      this.set(b, a, bit(bits, i));
    }
  }

  drawCodewords(codewords: readonly number[]) {
    const { size } = this;
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!this.fixed[y][x] && i < codewords.length * 8) {
            this.dark[y][x] = bit(codewords[i >>> 3], 7 - (i & 7));
            i++;
          }
        }
      }
    }
  }

  applyMask(mask: number) {
    const test = MASKS[mask];
    for (let y = 0; y < this.size; y++) for (let x = 0; x < this.size; x++) if (!this.fixed[y][x] && test(x, y)) this.dark[y][x] = !this.dark[y][x];
  }
}

const FINDER_LIKE = [[true, false, true, true, true, false, true, false, false, false, false], [false, false, false, false, true, false, true, true, true, false, true]];

/** The standard penalty score of a finished symbol (lower is better). */
export function penalty(modules: readonly (readonly boolean[])[]): number {
  const size = modules.length;
  let score = 0;
  const at = (x: number, y: number, vertical: boolean) => (vertical ? modules[x][y] : modules[y][x]);
  for (const vertical of [false, true]) {
    for (let y = 0; y < size; y++) {
      let run = 1;
      for (let x = 1; x <= size; x++) {
        if (x < size && at(x, y, vertical) === at(x - 1, y, vertical)) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      for (let x = 0; x + 11 <= size; x++) {
        for (const pattern of FINDER_LIKE) if (pattern.every((d, k) => at(x + k, y, vertical) === d)) score += 40;
      }
    }
  }
  for (let y = 0; y + 1 < size; y++) {
    for (let x = 0; x + 1 < size; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) score += 3;
    }
  }
  const dark = modules.reduce((n, row) => n + row.filter(Boolean).length, 0);
  const total = size * size;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

/**
 * Encode text (as UTF-8) at error correction level M. `mask` forces one of the eight masks
 * (tests); otherwise the lowest-penalty mask is used. Null when the text does not fit.
 */
export function encodeQr(text: string, { mask }: { mask?: number } = {}): QrCode | null {
  const bytes = new TextEncoder().encode(text);
  const version = versionFor(bytes.length);
  if (version === null) return null;
  const codewords = interleave(dataCodewords(bytes, version), version);
  const build = (m: number) => {
    const s = new Symbol(version);
    s.drawCodewords(codewords);
    s.applyMask(m);
    s.drawFormat(m);
    return s;
  };
  let best: { mask: number; symbol: Symbol } | null = null;
  if (mask !== undefined) {
    if (!Number.isInteger(mask) || mask < 0 || mask > 7) throw new Error(`QR mask must be 0 to 7, not ${mask}.`);
    best = { mask, symbol: build(mask) };
  } else {
    let lowest = Infinity;
    for (let m = 0; m < 8; m++) {
      const symbol = build(m);
      const p = penalty(symbol.dark);
      if (p < lowest) {
        lowest = p;
        best = { mask: m, symbol };
      }
    }
  }
  const chosen = best as { mask: number; symbol: Symbol };
  return { version, mask: chosen.mask, size: chosen.symbol.size, modules: chosen.symbol.dark };
}

/** SVG path data for the dark modules, one unit each, offset by a quiet zone of `border` modules. */
export function qrPath(code: QrCode, border = 4): string {
  const parts: string[] = [];
  code.modules.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x++;
      parts.push(`M${start + border} ${y + border}h${x - start}v1h-${x - start}z`);
    }
  });
  return parts.join("");
}
