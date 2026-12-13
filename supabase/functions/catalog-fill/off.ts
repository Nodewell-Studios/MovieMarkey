// catalog-fill, switched off (NOD-470). Deploy this over the real one (as index.ts) once a
// fill run says "left: 0", so nobody on the internet can make it read the whole posters
// table over and over in between runs.
//
// If you do this: leave the real catalog-fill deployed after a run
// Then this happens: nothing leaks, but anyone can call it as often as they like, and each
// call reads about 10,000 rows from the free database.
Deno.serve(() => new Response(JSON.stringify({ error: "catalog-fill is off. See docs/adding-movies.md." }), {
  status: 410,
  headers: { "Content-Type": "application/json" },
}));
