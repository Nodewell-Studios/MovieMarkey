// The Roku app (roku/): the zip a Roku installs, and Roku's own code checker (BrighterScript).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { rokuZip } from "../../scripts/roku-zip.mjs";
import { ProgramBuilder, DiagnosticSeverity } from "brighterscript";

test("the Roku zip has the manifest at the top and every screen", async () => {
  const zip = await rokuZip("roku");
  const text = zip.toString("latin1");
  assert.equal(zip.readUInt32LE(0), 0x04034b50, "starts like a zip file");
  for (const f of ["manifest", "source/main.brs", "components/MainScene.xml", "components/LinkView.xml", "components/HomeView.xml", "components/DetailsView.xml", "components/PosterItem.xml",
    "components/ApiTask.xml", "images/icon_fhd.png", "images/splash_fhd.jpg"]) {
    assert.ok(text.includes(f), `${f} is in the zip`);
  }
  assert.deepEqual(await rokuZip("roku"), zip, "the same folder always makes the same zip");
});

test("the Roku app's code has no errors (BrighterScript)", async () => {
  const builder = new ProgramBuilder();
  await builder.run({ rootDir: "roku", createPackage: false, copyToStaging: false, watch: false, logLevel: "error", retainStagingDir: false });
  const errors = builder.program.getDiagnostics().filter((d) => d.severity === DiagnosticSeverity.Error);
  assert.deepEqual(errors.map((d) => `${d.file?.pkgPath}:${d.range?.start.line + 1} ${d.message}`), []);
});

// The remake (NOD-376) swapped and deleted images, so check the zip really holds them: each
// file's stored check number (CRC-32) must match its bytes, or the Roku refuses the zip.
//
// If you do this: break the check-number maths in scripts/roku-zip.mjs
// Then this happens: this test fails, instead of the TV saying "install failed".
test("the Roku zip holds every roku/ file byte for byte, with the right check numbers", async () => {
  const { crc32 } = await import("node:zlib");
  const zip = await rokuZip("roku");
  const found = [];
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
    const size = zip.readUInt32LE(at + 18);
    const nameLength = zip.readUInt16LE(at + 26);
    const name = zip.toString("utf8", at + 30, at + 30 + nameLength);
    const data = zip.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    assert.equal(zip.readUInt16LE(at + 8), 0, `${name} is stored as it is (Roku reads that)`);
    assert.equal(zip.readUInt32LE(at + 14), crc32(data), `${name}'s check number`);
    assert.deepEqual(data, await readFile(`roku/${name}`), `${name} is unchanged`);
    found.push({ name, at, crc: crc32(data), size });
    at += 30 + nameLength + size;
  }
  // The list at the end (the "central directory") is what the Roku reads first: it must agree.
  let at = zip.length - 22;
  assert.equal(zip.readUInt32LE(at), 0x06054b50, "the zip ends with its closing record");
  assert.equal(zip.readUInt16LE(at + 10), found.length, "the closing record counts every file");
  at = zip.readUInt32LE(at + 16);
  for (const f of found) {
    const nameLength = zip.readUInt16LE(at + 28);
    assert.equal(zip.readUInt32LE(at), 0x02014b50, `${f.name} is in the list`);
    assert.deepEqual([zip.readUInt16LE(at + 6), zip.readUInt32LE(at + 16), zip.readUInt32LE(at + 24), zip.readUInt32LE(at + 42)],
      [20, f.crc, f.size, f.at], `${f.name}'s list entry matches the file`);
    assert.equal(zip.toString("utf8", at + 46, at + 46 + nameLength), f.name);
    at += 46 + nameLength;
  }
  const names = found.map((f) => f.name);
  assert.ok(names.includes("images/btn_focus.9.png") && !names.includes("images/pill.9.png"), "the new kit is packed, the old gold pill is gone");
});

// No Roku emulator exists, so these two read the code itself (NOD-415).
test("Roku Friends: the match hint never asks for less than 1 more movie", async () => {
  const src = await readFile("roku/components/FriendsView.brs", "utf8");
  assert.ok(!/NumText\(3 - f\.shared\)/.test(src), "the raw 3 - shared number is not shown");
  assert.match(src, /if need < 1 then need = 1/);
});

test("Roku Taste: a new or removed link takes the old taste off the screen", async () => {
  const src = await readFile("roku/components/TasteView.brs", "utf8");
  const onToken = src.slice(src.indexOf("sub onToken()"), src.indexOf("end sub", src.indexOf("sub onToken()")));
  assert.match(onToken, /m\.data = invalid/);
  assert.match(onToken, /m\.body\.visible = false/);
});

// The remake (NOD-376, Dec 2026) put the TV in the website's Looks. This keeps it there: every
// colour typed into roku/ must be one of the website's own.
//
// If you do this: type a colour that isn't in themes.css or palette.js into a roku/ file
// Then this happens: this test fails and names the file and the colour.
test("Roku colours all come from the website's colour box", async () => {
  const { readdir } = await import("node:fs/promises");
  const box = new Set();
  for (const f of ["src/styles/themes.css", "src/data/palette.js"]) {
    for (const [, hex] of (await readFile(f, "utf8")).matchAll(/#([0-9a-f]{6})\b/gi)) box.add(hex.toUpperCase());
  }
  box.add("FFFFFF").add("000000");
  const files = (await readdir("roku", { recursive: true })).filter((f) => /\.(brs|xml)$/.test(f));
  const strays = [];
  for (const f of files) {
    for (const [, hex] of (await readFile(`roku/${f}`, "utf8")).matchAll(/0x([0-9A-Fa-f]{6})(?:[0-9A-Fa-f]{2})?\b/g)) {
      if (!box.has(hex.toUpperCase())) strays.push(`roku/${f}: 0x${hex}`);
    }
  }
  assert.deepEqual(strays, []);
});

test("Roku: gold is for stars and Markey only (no gold pills, rings or buttons)", async () => {
  const { readdir } = await import("node:fs/promises");
  const gold = [];
  for (const f of (await readdir("roku", { recursive: true })).filter((n) => /\.(brs|xml)$/.test(n))) {
    const lines = (await readFile(`roku/${f}`, "utf8")).split("\n");
    lines.forEach((line, i) => {
      if (/0xFFD23F/i.test(line) && !/id="(score|eyebrow)"|^\s*'/.test(line)) gold.push(`roku/${f}:${i + 1}`);
    });
  }
  assert.deepEqual(gold, [], "only the star's number and Markey's eyebrow are gold");
});
