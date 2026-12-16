// Same words everywhere (STANDARDS Ease 5): when something fails, the message ends by telling you
// what to do next, the same way every time. That's "Try again." (or "...and try again.", "Try
// again in a minute."). When trying again can't help (the browser blocked copying), it names the
// one step that will work, ending "instead.".
//
// It reads every message in src/ whose first sentence says something failed ("couldn't",
// "went wrong") and starts with a capital letter, so a note for the console ("a part of this tab
// couldn't be drawn...") isn't counted.
//
// If you do this: add a toast that says "Couldn't save your list"
// Then this happens: this test fails and names the file and the words. Add "Try again." (or the
// step that works, ending "instead.").
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const SRC = new URL("../../src", import.meta.url).pathname;
const FOLDERS = ["ui", "store", "logic"];
const ENDINGS = [/try again\.$/i, /try again in a minute\.$/i, /instead\.$/];

function filesIn(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? filesIn(full) : name.endsWith(".js") ? [full] : [];
  });
}

// Every message in the code that says something failed: [file, words].
function failureMessages() {
  const out = [];
  for (const file of FOLDERS.flatMap((f) => filesIn(path.join(SRC, f)))) {
    const code = readFileSync(file, "utf8").split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
    for (const words of [...code.matchAll(/"([^"\n]*)"|`([^`\n]*)`/g)].map((m) => m[1] ?? m[2])) {
      const first = words.split(/(?<=[.!?:])\s/)[0];
      if (/^[A-Z]/.test(words) && /couldn't|went wrong/i.test(first)) out.push([path.relative(SRC, file), words]);
    }
  }
  return out;
}

test("there are failure messages to check (the search still finds them)", () => {
  assert.ok(failureMessages().length >= 25, `found only ${failureMessages().length}: did the files move?`);
});

test("every failure message ends with what to do next: Try again, or the step that works instead", () => {
  const off = failureMessages().filter(([, words]) => !ENDINGS.some((end) => end.test(words.trim())));
  assert.deepEqual(off, [], "these failure messages don't end with \"Try again.\" or \"...instead.\"");
});
