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
