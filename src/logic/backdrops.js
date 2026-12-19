// Big movie art (NOD-560): which of the 64 small backdrop files holds a movie, and how a
// saved backdrop path becomes a picture address. Shared by the TMDB scripts that write the
// files (scripts/backdrops-file.mjs) and the page that reads them (ui/movie-art.js), so both
// always agree on which file a movie is in.
//
// If you do this: put every movie's backdrop in one file (or in the movie file)
// Then this happens: every visit downloads ~600 KB of picture names to show 5 of them.
// Split 64 ways, Home's billboard needs at most 5 files of ~5 KB each.
//
// If you do this: change SHARDS or shardOf
// Then this happens: the page looks for movies in the wrong files until the files are
// written again (node scripts/tmdb-scores.mjs rewrites all 64).
export const SHARDS = 64;

// The file number (0 to 63) a movie id lives in: a fixed mix of its letters (FNV-1a), so the
// movies spread evenly over the 64 files.
//
// If you do this: use a plain "times 31" sum
// Then this happens: only the last letters count (31 times anything, cut to 64, forgets the
// rest), and half the files stay empty while others get thousands of movies.
export function shardOf(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  h ^= h >>> 16;
  return (h >>> 0) % SHARDS;
}

// A TMDB picture path: "/abc123.jpg". Anything else is refused, so a bad file can't point
// the page at another website.
const PATH = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/;
export const isBackdropPath = (path) => typeof path === "string" && PATH.test(path);

// The picture's address. w1280 is TMDB's size for a full-width picture on a computer.
export function backdropUrl(path, size = "w1280") {
  return isBackdropPath(path) ? `https://image.tmdb.org/t/p/${size}${path}` : "";
}
