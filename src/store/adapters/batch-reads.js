// Shared readers for everyone's reviews and the movies sent to you (NOD-511).
// Before, each friend on the page had their own reader: 30 friends = 30 review downloads
// every minute, plus 30 live listeners on "movies sent to me" that all woke up together.
// Now one reader serves everyone, and the every-minute check asks only "what changed?".

const toRows = (data, idKey, map) => (data || []).map((r) => ({ id: r[idKey], data: map(r) }));
const asReview = (r) => ({ text: r.text, at: r.at });
const asRec = (r) => ({ to: r.to_id, movieId: r.movie_id, note: r.note, at: r.at });

// Reviews. watch(personId, cb) hands cb that person's reviews now and whenever they change.
// check() is the cheap re-read (run on focus and every minute): it downloads only
// (person, movie, at) for everyone, about 80 bytes a review instead of up to 4,000, and
// re-reads the full text only for people whose list changed. A review that's edited gets
// a new `at`, a deleted one disappears from the list, so both are caught.
//
// If you do this: make check() read the text column again
// Then this happens: every open tab downloads every friend's whole reviews every minute
// (about 6 MB an hour with 10 chatty friends), which is what burns the free 5 GB.
export function reviewBook({ supabase, allRows, wait = 150 }) {
  const who = new Map(); // personId -> cb
  const seen = new Map(); // "person|movie" -> at
  const fresh = new Set(); // people not read yet
  let timer = null;
  const key = (r) => `${r.person_id}|${r.movie_id}`;
  // Paged reads need an order that never ties: a person and a movie together are unique.
  const read = (cols, ids) => allRows(() => supabase.from("reviews").select(cols).in("person_id", ids).order("movie_id"), "person_id");

  async function full(ids) {
    if (!ids.length) return;
    const { data, error } = await read("person_id, movie_id, text, at", ids);
    if (error) return; // the next check tries again
    const mine = new Set(ids);
    for (const k of [...seen.keys()]) if (mine.has(k.slice(0, k.indexOf("|")))) seen.delete(k);
    for (const r of data || []) seen.set(key(r), r.at);
    for (const id of ids) who.get(id)?.(toRows((data || []).filter((r) => r.person_id === id), "movie_id", asReview));
  }

  async function check() {
    const ids = [...who.keys()].filter((id) => !fresh.has(id));
    if (!ids.length) return;
    const { data, error } = await read("person_id, movie_id, at", ids);
    if (error) return;
    const now = new Map((data || []).map((r) => [key(r), r.at]));
    const changed = new Set();
    for (const [k, at] of now) if (seen.get(k) !== at) changed.add(k.slice(0, k.indexOf("|")));
    const asked = new Set(ids);
    for (const k of seen.keys()) {
      const person = k.slice(0, k.indexOf("|"));
      if (asked.has(person) && !now.has(k)) changed.add(person);
    }
    if (changed.size) await full([...changed]);
  }

  function watch(personId, cb) {
    who.set(personId, cb);
    fresh.add(personId);
    clearTimeout(timer);
    // People arrive one after another as the page reads them: gather them into one read.
    timer = setTimeout(() => {
      const ids = [...fresh];
      fresh.clear();
      full(ids);
    }, wait);
  }
  return { watch, check };
}

// Movies friends sent to you. One live listener for "sent to me" and one read, split by
// who sent it, instead of one listener and one read per friend.
//
// If you do this: open a listener per friend again
// Then this happens: one sent movie wakes all 30 listeners, so 30 live messages and 30
// reads instead of 1 (and 30 of Supabase's 100 channels per page are used up).
export function recInbox({ supabase, allRows, live, toId }) {
  const who = new Map(); // fromId -> cb
  let last = null;
  let started = false;
  const send = (fromId, cb) => cb(toRows((last || []).filter((r) => r.from_id === fromId), "id", asRec));
  async function read() {
    const { data, error } = await allRows(() => supabase.from("recs").select("id, from_id, to_id, movie_id, note, at").eq("to_id", toId), "id");
    if (error) return;
    last = data || [];
    for (const [fromId, cb] of who) send(fromId, cb);
  }
  function watch(fromId, cb) {
    who.set(fromId, cb);
    if (last) send(fromId, cb);
    if (started) return;
    started = true;
    // A moment's wait so the friends the page lists together share the first read.
    setTimeout(() => live(supabase, `inbox:${toId}`, "recs", `to_id=eq.${toId}`, read), 50);
  }
  return { watch };
}
