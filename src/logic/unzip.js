// Opens a .zip file in the browser, with no extra library. Used by the Letterboxd import,
// so the person can drop in the file Letterboxd gave them without unpacking it first.
//
// A zip is: each file's bytes (usually squeezed smaller, "deflate"), then at the very end a
// table of contents saying which files there are and where each one starts. This reads the
// table, picks the files asked for, and lets the browser's own un-squeezer
// (DecompressionStream) open them.
//
// If you do this: open every file in the zip
// Then this happens: profile.csv (email, name, bio) gets read into memory too. `want` is
// asked about each file's NAME first, and a file it says no to is never opened.

const MAX_FILE = 12 * 1024 * 1024;  // biggest single file opened (a huge diary is about 1 MB)
const MAX_FILES = 2000;             // entries looked at in the table of contents

export const canUnzip = () => typeof DecompressionStream === "function";

// Does this start like a zip? (Every zip begins with the letters "PK".)
export const looksLikeZip = (bytes) => bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;

async function inflate(bytes, limit) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // A "zip bomb" is a tiny file that opens into gigabytes. Stop long before that.
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new Error("too big");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// bytes: Uint8Array of the whole zip. want(name) -> true for the files to open.
// Returns [{ name, text }]. Throws Error("not a zip") when the table of contents can't be found.
export async function readZip(bytes, want = () => true) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The table of contents' own address is in the last few bytes of the file.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("not a zip");
  const count = Math.min(view.getUint16(end + 10, true), MAX_FILES);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder("utf-8");
  const out = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/") || !want(name)) continue;
    if (size > MAX_FILE || packed > MAX_FILE) continue;
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + packed);
    let raw;
    if (method === 0) raw = data;                       // stored as it is
    else if (method === 8) {                            // squeezed
      try {
        raw = await inflate(data, MAX_FILE);
      } catch {
        continue;
      }
    } else continue;                                    // a kind of squeezing browsers can't open
    out.push({ name, text: decoder.decode(raw) });
  }
  return out;
}
