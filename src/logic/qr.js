// QR codes, drawn by the page itself. Nothing is sent to any outside service: the link
// goes in, a grid of dark and light squares comes out, all inside your browser.
//
// What it makes: a standard QR code holding plain text (byte mode), with "M" error
// correction (the code still scans with about 15% of it smudged or covered).
// Sizes 1 to 9 are supported, which is room for 180 characters. A friend link is about 75.
//
// If you do this: change one number in the tables below
// Then this happens: the code still LOOKS like a QR code but phone cameras can't read it.
// tests/tabs/qr.test.js catches that, because it compares against codes checked with a real reader.

import { QR } from "../data/palette.js";

const MAX_VERSION = 9;
// Per size (version 1..9), for error correction level M:
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22]; // check bytes in each block
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5];                 // how many blocks the data is split into

// How many squares can hold data in a code of this size (everything but the fixed patterns).
function rawModules(ver) {
  let n = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const a = Math.floor(ver / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (ver >= 7) n -= 36;
  }
  return n;
}
const dataBytes = (ver) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * BLOCKS[ver];

// ---- error correction (Reed-Solomon over GF(256)) ----
function mul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function divisor(degree) {
  const out = new Array(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      out[j] = mul(out[j], root);
      if (j + 1 < degree) out[j] ^= out[j + 1];
    }
    root = mul(root, 2);
  }
  return out;
}
function remainder(data, div) {
  const out = new Array(div.length).fill(0);
  for (const b of data) {
    const factor = b ^ out.shift();
    out.push(0);
    div.forEach((c, i) => {
      out[i] ^= mul(c, factor);
    });
  }
  return out;
}

// Text -> the full list of bytes that go into the grid (data + check bytes, shuffled together).
function codewords(bytes, ver) {
  const cap = dataBytes(ver);
  const bits = [];
  const push = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  push(4, 4);               // "byte mode"
  push(bytes.length, 8);    // how many bytes follow
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, cap * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < cap; pad ^= 0xec ^ 0x11) data.push(pad);

  const nBlocks = BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver];
  const total = Math.floor(rawModules(ver) / 8);
  const nShort = nBlocks - (total % nBlocks);
  const shortLen = Math.floor(total / nBlocks);
  const div = divisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < nBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
    k += dat.length;
    const ecc = remainder(dat, div);
    if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((block, j) => {
      if (i !== shortLen - eccLen || j >= nShort) out.push(block[i]);
    });
  }
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, _y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// How hard a grid is for a camera to read (lower is better). The standard's four checks.
function penalty(m) {
  const n = m.length;
  let score = 0;
  const lines = [];
  for (let i = 0; i < n; i++) {
    lines.push(m[i]);
    lines.push(m.map((row) => row[i]));
  }
  for (const line of lines) {
    // 1: long runs of one colour
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    // 3: anything that looks like the big corner squares
    const s = line.map((v) => (v ? 1 : 0)).join("");
    for (let i = 0; i + 11 <= n; i++) {
      const part = s.slice(i, i + 11);
      if (part === "10111010000" || part === "00001011101") score += 40;
    }
  }
  // 2: 2x2 blocks of one colour
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
    }
  }
  // 4: too much dark or too much light overall
  let dark = 0;
  for (const row of m) for (const v of row) if (v) dark++;
  score += Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
  return score;
}

// The grid for a text: rows of true (dark) / false (light). null if the text is too long.
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let ver = 1;
  while (ver <= MAX_VERSION && dataBytes(ver) * 8 < 12 + bytes.length * 8) ver++;
  if (ver > MAX_VERSION) return null;

  const n = ver * 4 + 17;
  const grid = Array.from({ length: n }, () => new Array(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false)); // squares that aren't data
  const set = (x, y, dark) => {
    grid[y][x] = !!dark;
    fixed[y][x] = true;
  };

  // The dotted lines between the corner squares
  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // The three big corner squares
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
      }
    }
  }
  // The small squares that help a camera read bigger codes
  if (ver >= 2) {
    const count = Math.floor(ver / 7) + 2;
    const step = Math.floor((ver * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
    const at = [6];
    for (let p = n - 7; at.length < count; p -= step) at.splice(1, 0, p);
    at.forEach((cx, i) => at.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === count - 1) || (i === count - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }));
  }
  // The strip that tells the camera which mask and error correction are used (written twice)
  const format = (mask) => {
    const data = mask; // level M is 00, so only the mask number is left
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  format(0); // holds the place; the real one is written once the mask is picked
  // Bigger codes also say their size
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }

  // The data, laid in a zigzag from the bottom right corner
  const words = codewords(bytes, ver);
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert;
        if (!fixed[y][x] && i < words.length * 8) {
          grid[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }

  // Flip squares with each of the 8 standard patterns and keep the easiest one to read
  const flip = (mask) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[mask](x, y)) grid[y][x] = !grid[y][x];
  };
  let best = 0, bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    flip(mask);
    format(mask);
    const score = penalty(grid);
    if (score < bestScore) {
      best = mask;
      bestScore = score;
    }
    flip(mask); // flipping twice puts it back
  }
  flip(best);
  format(best);
  return grid;
}

// The picture: dark squares on a white card with the blank border cameras need.
// Always dark-on-white, even on the dark site: some phone cameras can't read light-on-dark.
export function qrSvg(text, { label = "QR code" } = {}) {
  const grid = qrMatrix(text);
  if (!grid) return "";
  const quiet = 4, size = grid.length + quiet * 2;
  let d = "";
  grid.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  }));
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}"
    shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="${QR.light}"/><path d="${d}" fill="${QR.dark}"/></svg>`;
}
