// Import from Letterboxd: opening the file you chose, in this browser (it's never uploaded).
// A .zip is unzipped here and only its five movie lists are read. ui/letterboxd.js uses it.
import { fileKind, skipByName } from "../logic/letterboxd.js";
import { readZip, canUnzip, looksLikeZip } from "../logic/unzip.js";
import { MAX_UPLOAD } from "./letterboxd-views.js";

const readAs = (file, how) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error || new Error("read failed"));
  if (how === "text") r.readAsText(file);
  else r.readAsArrayBuffer(file);
});

// Each file's text, or { error } with what to tell you.
export async function readFiles(files) {
  const texts = [];
  try {
    for (const f of files) {
      if (f.size > MAX_UPLOAD) return { error: "That file is far bigger than a Letterboxd export. Check it's the right one." };
      const name = String(f.name || "");
      if (/\.zip$/i.test(name) || /zip/i.test(f.type || "")) {
        const bytes = new Uint8Array(await readAs(f, "bytes"));
        if (!looksLikeZip(bytes)) return { error: "That .zip file couldn't be opened. Download it from Letterboxd again." };
        if (!canUnzip()) return { error: "This browser can't open .zip files. Unzip it yourself, then choose the .csv files inside (watched, ratings, diary, reviews, watchlist)." };
        // Only the five movie lists are opened. Everything else in the zip is passed over by name.
        texts.push(...(await readZip(bytes, (inside) => Boolean(fileKind(inside)))));
      } else if (!skipByName(name)) {
        texts.push({ name, text: await readAs(f, "text") });
      }
    }
  } catch {
    return { error: "That file couldn't be read. Download it from Letterboxd again and try once more." };
  }
  return { texts };
}
