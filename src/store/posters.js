// Real movie posters, shared by everyone.
// load(builtIn) takes the built-in movies' posters, which came inside the movie file
// (NOD-501), and asks Supabase only for the posters of movies people added.
// ask() is called with the movies just drawn on screen that have none yet: the server looks
// those up on TMDB (20 at a time) and saves them, so the first person to see a movie fetches
// its poster and everyone after gets it straight from the table.
import { isSafeId } from "../logic/validate.js";

export function createPosters(core) {
  const { state, emitPosters } = core;
  let postersReady = false;   // the shared list has been read
  let posterBusy = false;
  const posterQueue = [];
  const posterAsked = new Set(); // asked this visit, so a redraw doesn't ask twice
  function takePosters({ posters = {}, tmdbIds = {} } = {}) {
    for (const [id, path] of Object.entries(posters)) if (isSafeId(id)) state.posters.set(id, path);
    for (const [id, n] of Object.entries(tmdbIds)) if (isSafeId(id) && Number.isInteger(n) && n > 0) state.tmdbIds.set(id, n);
  }
  async function askPosters(asks) {
    for (const a of asks) {
      if (posterAsked.has(a.id) || state.posters.has(a.id)) continue;
      posterAsked.add(a.id);
      posterQueue.push(a);
    }
    if (posterBusy || !postersReady || !core.adapter?.findPosters) return;
    posterBusy = true;
    try {
      while (posterQueue.length) {
        const batch = posterQueue.splice(0, 20).filter((a) => !state.posters.has(a.id));
        if (!batch.length) continue;
        let found;
        try {
          found = await core.adapter.findPosters(batch);
        } catch {
          // try again next visit
          break;
        }
        takePosters(found);
        emitPosters();
      }
    } finally { posterBusy = false; }
  }
  async function loadPosters(builtIn = null) {
    if (!core.adapter?.getPosters) return false;
    if (builtIn) takePosters(builtIn);
    try {
      takePosters(await core.adapter.getPosters([...state.added.keys()]));
    } catch { return false; }
    postersReady = true;
    emitPosters();
    if (posterQueue.length) askPosters([]);
    return true;
  }
  // More built-in posters, from the rest of the movies (data/movies-file.js): no Supabase read.
  function morePosters(builtIn) {
    takePosters(builtIn);
    emitPosters();
  }
  return { take: takePosters, ask: askPosters, load: loadPosters, more: morePosters };
}
