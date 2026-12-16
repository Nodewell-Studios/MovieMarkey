// Cast awards on the movie page (NOD-448): which awards count, how Wikidata's answer is
// read, the device copy, and the line under an actor's name on the page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { awardsQuery, awardsUrl, majorAward, parseAwards, awardsOf, awardText, nameKey } from "../../src/logic/awards.js";
import { pause } from "../wait.js";

const row = (person, award, date) => ({ personLabel: { value: person }, awardLabel: { value: award }, ...(date ? { date: { value: date } } : {}) });
const answer = (...rows) => ({ results: { bindings: rows } });

test("only the big acting awards count, said short", () => {
  const cases = {
    "Academy Award for Best Supporting Actor": ["Oscar", "Best Supporting Actor"],
    "Academy Award for Best Actress": ["Oscar", "Best Actress"],
    "Golden Globe Award for Best Actor – Motion Picture Drama": ["Golden Globe", "Best Actor – Drama"],
    "Golden Globe Award for Best Actress – Motion Picture Musical or Comedy": ["Golden Globe", "Best Actress – Musical or Comedy"],
    "Golden Globe Award for Best Supporting Actor – Motion Picture": ["Golden Globe", "Best Supporting Actor"],
    "BAFTA Award for Best Actor in a Supporting Role": ["BAFTA", "Best Supporting Actor"],
    "BAFTA Award for Best Actress in a Leading Role": ["BAFTA", "Best Actress"],
    "Screen Actors Guild Award for Outstanding Performance by a Male Actor in a Supporting Role": ["SAG", "Best Supporting Actor"],
    "Screen Actors Guild Award for Outstanding Performance by a Female Actor in a Leading Role": ["SAG", "Best Actress"],
    "Cannes Film Festival Award for Best Actor": ["Cannes", "Best Actor"],
    "Best Actress Award (Cannes Film Festival)": ["Cannes", "Best Actress"],
  };
  for (const [label, [award, category]] of Object.entries(cases)) {
    assert.deepEqual(majorAward(label), { award, category }, label);
  }
  for (const no of [
    "Academy Award for Best Picture", "Academy Award for Best Director", // not for the role
    "Golden Globe Award for Best Actor – Television Series Drama", // TV
    "Screen Actors Guild Award for Outstanding Performance by a Cast in a Motion Picture", // whole cast
    "MTV Movie Award for Best Villain", "Saturn Award for Best Supporting Actor", "", null,
  ]) assert.equal(majorAward(no), null, String(no));
});

test("Wikidata's answer becomes a tidy list: wins for this movie, Oscars first, no repeats", () => {
  const list = parseAwards(answer(
    row("Heath Ledger", "BAFTA Award for Best Actor in a Supporting Role", "2009-02-08T00:00:00Z"),
    row("Heath Ledger", "Academy Award for Best Supporting Actor", "2009-02-22T00:00:00Z"),
    row("Heath Ledger", "Academy Award for Best Supporting Actor", "2009-02-22T00:00:00Z"), // said twice
    row("Christopher Nolan", "Academy Award for Best Director"), // not an acting award
    row("Q12345", "Academy Award for Best Actor"), // no English name: skipped
  ));
  assert.deepEqual(list, [
    { name: "Heath Ledger", award: "Oscar", category: "Best Supporting Actor", year: 2009 },
    { name: "Heath Ledger", award: "BAFTA", category: "Best Supporting Actor", year: 2009 },
  ]);
  for (const odd of [null, {}, { results: {} }, { results: { bindings: "x" } }, answer(null, {}, row(5, "Academy Award for Best Actor"))]) {
    assert.deepEqual(parseAwards(odd), []);
  }
});

test("a cast name finds its awards whatever the accents and capitals", () => {
  const list = [{ name: "Penélope Cruz", award: "Oscar", category: "Best Supporting Actress", year: 2009 }];
  assert.equal(awardsOf(list, "Penelope Cruz").length, 1);
  assert.equal(awardsOf(list, "PENÉLOPE CRUZ").length, 1);
  assert.equal(awardsOf(list, "Javier Bardem").length, 0);
  assert.equal(awardsOf(undefined, "Penelope Cruz").length, 0);
  assert.equal(nameKey("J.K. Simmons"), "j k simmons");
  assert.equal(awardText(list[0]), "Oscar · Best Supporting Actress");
});

test("the question sent to Wikidata holds only the movie's TMDB number", () => {
  assert.match(awardsQuery(155), /wdt:P4947 "155"/);
  for (const bad of [0, -1, "155; DROP", "abc", null, 1.5]) assert.equal(awardsQuery(bad), null, String(bad));
  const url = new URL(awardsUrl(155));
  assert.equal(url.origin, "https://query.wikidata.org");
  assert.deepEqual([...url.searchParams.keys()].sort(), ["format", "query"]);
});

// The browser side: asks once, keeps a copy on the device, shows nothing on failure.
async function freshAwards(sameDevice = false) {
  if (!sameDevice) globalThis.localStorage = new JSDOM("", { url: "https://moviemarkey.test/" }).window.localStorage;
  const mod = await import(`../../src/ui/movie-page/awards.js?${Math.random()}`);
  return mod;
}

test("asks Wikidata once per movie and keeps the answer on this device", async (t) => {
  t.after(() => { delete globalThis.localStorage; });
  const { loadAwards, awardsFor } = await freshAwards();
  let asked = 0;
  const fetchOk = async (url) => {
    asked++;
    assert.match(url, /^https:\/\/query\.wikidata\.org\/sparql\?/);
    return { ok: true, json: async () => answer(row("Heath Ledger", "Academy Award for Best Supporting Actor", "2009-02-22")) };
  };
  assert.equal(awardsFor(155), undefined, "not known before asking");
  const [a, b] = await Promise.all([loadAwards(155, fetchOk), loadAwards(155, fetchOk)]);
  assert.equal(asked, 1, "two opens at once ask once");
  assert.equal(a, b);
  assert.equal(a[0].award, "Oscar");
  const saved = JSON.parse(localStorage.getItem("moviemarkey:awards"));
  assert.deepEqual(Object.keys(saved), ["155"]);
  assert.deepEqual(Object.keys(saved["155"]).sort(), ["at", "list"], "only the time and the public awards are kept");

  // A new visit reads the device copy without asking again.
  const again = await freshAwards(true);
  assert.equal(again.awardsFor(155)[0].category, "Best Supporting Actor");
  await again.loadAwards(155, fetchOk);
  assert.equal(asked, 1);
});

test("while the page draws: asks once, tells the page when awards land, and gives up quietly on failure", async (t) => {
  t.after(() => { delete globalThis.localStorage; });
  const { wantAwards, onAwards } = await freshAwards();
  const heard = [];
  onAwards((id, list) => heard.push([id, list.length]));
  let asked = 0;
  const ok = async () => { asked++; return { ok: true, json: async () => answer(row("Heath Ledger", "Academy Award for Best Supporting Actor")) }; };
  assert.equal(wantAwards(155, ok), undefined, "not known yet");
  assert.equal(wantAwards(155, ok), undefined, "a redraw meanwhile doesn't ask again");
  await pause(10);
  assert.equal(asked, 1);
  assert.deepEqual(heard, [[155, 1]]);
  assert.equal(wantAwards(155, ok)[0].award, "Oscar");

  const bad = async () => { asked++; throw new Error("offline"); };
  wantAwards(7, bad);
  await pause(10);
  assert.equal(wantAwards(7, bad), undefined);
  assert.equal(asked, 2, "a failed movie isn't asked again on every redraw");
  assert.equal(heard.length, 1, "nothing to tell the page");
  assert.equal(wantAwards(undefined, bad), undefined, "no TMDB number, no lookup");
});

test("a failed lookup or a tampered device copy shows nothing", async (t) => {
  t.after(() => { delete globalThis.localStorage; });
  const { loadAwards, awardsFor } = await freshAwards();
  assert.equal(await loadAwards(1, async () => ({ ok: false })), null);
  assert.equal(await loadAwards(2, async () => { throw new Error("offline"); }), null);
  assert.equal(awardsFor(1), undefined, "a failure isn't remembered, so it's tried again next time");
  assert.equal(await loadAwards("nope", async () => { throw new Error("never asked"); }), null);

  localStorage.setItem("moviemarkey:awards", JSON.stringify({ 9: { at: Date.now(), list: [
    { name: "<img src=x onerror=alert(1)>", award: "Hacked", category: "Best Actor", year: 2000 },
    { name: "Real Person", award: "Oscar", category: "Best Actor", year: null },
  ] } }));
  const again = await freshAwards(true);
  assert.deepEqual(again.awardsFor(9).map((a) => a.name), ["Real Person"]);
});

test("the privacy page names Wikidata and the device copy", async () => {
  const policy = await readFile(new URL("../../site/privacy.html", import.meta.url), "utf8");
  assert.match(policy, /<td>Wikidata/);
  assert.match(policy, /cast awards of the last 150 movies/);
});

test("the movie page shows the award under the actor who won it, and nothing for the rest", async () => {
  const { castRow } = await import("../../src/ui/movie-page/cast-awards.js");
  const wins = parseAwards(answer(row("Heath Ledger", "Academy Award for Best Supporting Actor", "2009-02-22")));
  const draw = (list) => new JSDOM(`<ul class="cast">${[["Christian Bale", "Bruce Wayne"], ["Heath Ledger", "Joker"]]
    .map(([name, role]) => castRow({ name, role }, list, name)).join("")}</ul>`).window.document;
  // Not looked up yet, or nothing found: just the names, no empty award line.
  for (const none of [undefined, []]) {
    const doc = draw(none);
    assert.equal(doc.querySelectorAll(".cast li").length, 2);
    assert.equal(doc.querySelector(".cast-awards"), null);
  }
  const [bale, heath] = draw(wins).querySelectorAll(".cast li");
  assert.equal(bale.querySelector(".cast-awards"), null, "no award, no block");
  assert.equal(heath.querySelector(".cast-award").textContent.trim(), "Oscar · Best Supporting Actor");
  assert.match(heath.querySelector(".cast-award").title, /2009/);
  assert.equal(heath.querySelector(".meta").textContent, "Joker");
});
