// Where to watch on the movie page: repeats folded, popular services first, and where
// each logo goes (logic/watch-links.js).
import test from "node:test";
import assert from "node:assert/strict";
import { tidyWatch, serviceLink, serviceKey, isPopular } from "../../src/logic/watch-links.js";

const P = (name) => ({ name, logo: "/x.jpg" });
const IT_FOLLOWS = { title: "It Follows", year: 2014 };

test("the same service under two names counts once", () => {
  assert.equal(serviceKey("Amazon Prime Video with Ads"), "amazon prime video");
  assert.equal(serviceKey("Netflix basic with Ads"), "netflix");
  assert.equal(serviceKey("Peacock Premium Plus"), "peacock");
  assert.equal(serviceKey("Paramount Plus Essential"), "paramount plus");
});

test("popular services show first, channels and small ones go under View more", () => {
  const groups = tidyWatch({
    stream: [P("Amazon Prime Video"), P("Philo"), P("YouTube TV"), P("Amazon Prime Video with Ads"), P("MovieSphere+ Amazon Channel")],
    free: [P("Kanopy"), P("Pluto TV"), P("Amazon Prime Video with Ads"), P("Amazon MX Player")],
    buy: [P("Amazon Video"), P("Apple TV Store"), P("Google Play Movies"), P("YouTube"), P("Fandango At Home")],
  });
  const names = (list) => list.map((p) => p.name);
  assert.deepEqual(groups.map((g) => g.kind), ["stream", "free", "buy"]);
  assert.deepEqual(names(groups[0].top), ["Amazon Prime Video"]);
  assert.deepEqual(names(groups[0].more), ["Philo", "YouTube TV", "MovieSphere+ Amazon Channel"], "the with-ads copy is gone");
  assert.deepEqual(names(groups[1].top), ["Pluto TV"]);
  assert.deepEqual(names(groups[1].more), ["Kanopy", "Amazon MX Player"], "Prime with ads already showed under Stream");
  assert.equal(groups[2].more.length, 0, "the big stores all show");
  assert.equal(isPopular("Max Amazon Channel"), false);
});

test("a group with no big name still shows its first service", () => {
  const [g] = tidyWatch({ stream: [P("Philo"), P("Kanopy")], free: [], buy: [] });
  assert.deepEqual(g.top.map((p) => p.name), ["Philo"]);
  assert.deepEqual(g.more.map((p) => p.name), ["Kanopy"]);
  assert.deepEqual(tidyWatch(null), []);
});

test("each logo opens the service's search, or TMDB's watch page", () => {
  const tmdb = "https://www.themoviedb.org/movie/270303-it-follows/watch?locale=US";
  assert.equal(serviceLink("Netflix", IT_FOLLOWS, tmdb), "https://www.netflix.com/search?q=It%20Follows");
  assert.equal(serviceLink("Amazon Prime Video with Ads", IT_FOLLOWS, tmdb), "https://www.amazon.com/s?k=It%20Follows&i=instant-video");
  assert.equal(serviceLink("YouTube", IT_FOLLOWS, tmdb), "https://www.youtube.com/results?search_query=It%20Follows%202014%20movie");
  assert.equal(serviceLink("Philo", IT_FOLLOWS, tmdb), tmdb, "no public search: TMDB's page, which links to it");
  assert.equal(serviceLink("Netflix", { title: "" }, tmdb), tmdb);
});
