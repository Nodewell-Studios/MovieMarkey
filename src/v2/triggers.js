// v2: trigger warnings from DoesTheDogDie.com ("Does the dog die?", "Is there self-harm?" ...).
// Each topic is a community vote: how many people said yes, it's in the movie, and how many no.
// Runs on the server (supabase/functions/movies turns DoesTheDogDie's answers into this shape)
// and in the page (sorting topics into yes / unclear / no for the Triggers view).
//
// Required credit wherever these show: "Powered by DoesTheDogDie.com", linked.
//
// If you do this: show a topic with few or split votes as "not in the movie"
// Then this happens: someone avoiding that topic trusts a guess. A wrong "safe" label is
// worse than no label, so anything unsure is shown as unclear, never as safe.

export const DTDD_CREDIT = "Powered by DoesTheDogDie.com";
export const DTDD_HOME = "https://www.doesthedogdie.com";

const MOVIE_TYPE = 15; // DoesTheDogDie's item type for movies
const MAX_TOPICS = 300;
const TOPIC_CHARS = 80; // the longest topic name kept

// A DoesTheDogDie page for one of its items. Anything odd -> null.
export function dtddPage(id) {
  return Number.isInteger(id) && id > 0 && id < 1e9 ? `${DTDD_HOME}/media/${id}` : null;
}

// GET /items?tmdb=<number> -> the DoesTheDogDie id of that movie, or null.
export function pickDtddItem(list, tmdbId) {
  const items = Array.isArray(list) ? list : Array.isArray(list?.items) ? list.items : [];
  const isMovie = (it) => it?.itemTypeId === MOVIE_TYPE || it?.ItemTypeId === MOVIE_TYPE || /^movie$/i.test(it?.itemTypeName ?? it?.itemType?.name ?? "");
  const hit = items.find((it) => Number(it?.tmdbId) === tmdbId && isMovie(it))
    ?? items.find((it) => Number(it?.tmdbId) === tmdbId);
  return Number.isInteger(hit?.id) && hit.id > 0 ? hit.id : null;
}

// GET /items/<id> (and, if its stats don't carry names, GET /topics) -> what we keep:
// { found: true, dtddId, topics: [{ name, yes, no }] }.
export function fromDtdd(detail, dtddId, topicList = []) {
  const stats = detail?.topicItemStats ?? detail?.item?.topicItemStats ?? [];
  const names = new Map((Array.isArray(topicList) ? topicList : []).map((t) => [t?.id, t?.name]));
  const topics = (Array.isArray(stats) ? stats : []).map((s) => ({
    name: s?.topicName ?? s?.topic?.name ?? names.get(s?.topicId),
    yes: s?.yesSum,
    no: s?.noSum,
  }));
  return validateTriggers({ found: true, dtddId, topics });
}

// Whether a DoesTheDogDie detail answer is missing topic names (so /topics is needed).
export const needsTopicNames = (detail) =>
  (detail?.topicItemStats ?? detail?.item?.topicItemStats ?? []).some((s) => !(s?.topicName ?? s?.topic?.name));

const count = (v) => (Number.isInteger(v) && v >= 0 && v < 1e8 ? v : 0);

// The checkpoint for trigger data, on the server before saving and in the page after loading.
export function validateTriggers(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.found !== true) return { found: false, dtddId: null, topics: [] };
  const seen = new Set();
  const topics = [];
  for (const t of Array.isArray(raw.topics) ? raw.topics : []) {
    if (topics.length >= MAX_TOPICS) break;
    const name = typeof t?.name === "string" ? t.name.trim().slice(0, TOPIC_CHARS) : "";
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    topics.push({ name, yes: count(t.yes), no: count(t.no) });
  }
  return { found: true, dtddId: Number.isInteger(raw.dtddId) && raw.dtddId > 0 ? raw.dtddId : null, topics };
}

// Sort topics for the Triggers view.
//   yes:     at least 3 votes and 60%+ say it's in the movie
//   no:      at least 3 votes and 60%+ say it isn't
//   unclear: everything else (few votes, or split)
export function groupTopics(topics) {
  const out = { yes: [], unclear: [], no: [] };
  for (const t of topics || []) {
    const total = t.yes + t.no;
    if (total >= 3 && t.yes / total >= 0.6) out.yes.push(t);
    else if (total >= 3 && t.no / total >= 0.6) out.no.push(t);
    else out.unclear.push(t);
  }
  out.yes.sort((a, b) => b.yes - a.yes || a.name.localeCompare(b.name));
  out.unclear.sort((a, b) => b.yes + b.no - (a.yes + a.no) || a.name.localeCompare(b.name));
  out.no.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
