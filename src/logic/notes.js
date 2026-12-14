// Movie notes: the small back-and-forth under a movie a friend sent you.
//
// A "thread" is one sent movie (its note is the first message) plus the replies under it.
// This file only decides WHICH threads show on Home; the database decides who can read
// and write them (supabase/migrations/0008_rec_replies.sql).

export const NOTES_DAYS = 30;      // a thread leaves Home this long after its last reply
const NOTES_ON_HOME = 6;    // most threads shown at once

// The sent movie's own id: the part after the colon in "<sender>:<its own id>".
export const recOwnId = (recKey) => String(recKey || "").split(":").pop();

// Threads that already have a reply, newest activity first.
//   recs        sent movies I'm on (the ones I sent + the ones friends sent me)
//   replies     Map: sent movie's own id -> replies, oldest first
//   skip        ids already shown in the "From friends" inbox (no doubles)
//   friendIds   only threads with a current friend show
//   knows       (movieId) => true when we can show that movie
//
// If you do this: drop the `friendIds` check
// Then this happens: notes from someone you removed as a friend keep showing on Home.
export function noteThreads({ recs, replies, meId, friendIds, skip = new Set(), knows = () => true, now = Date.now() }) {
  const out = [];
  for (const rec of recs) {
    if (skip.has(rec.id)) continue;
    const list = replies.get(recOwnId(rec.id)) || [];
    if (!list.length) continue;
    const other = rec.from === meId ? rec.to : rec.from;
    if (!friendIds.has(other) || !knows(rec.movieId)) continue;
    const last = list[list.length - 1];
    if (now - last.at > NOTES_DAYS * 86400000) continue;
    out.push({ rec, other, replies: list, lastAt: last.at, yourTurn: last.from !== meId });
  }
  return out.sort((a, b) => b.lastAt - a.lastAt).slice(0, NOTES_ON_HOME);
}
