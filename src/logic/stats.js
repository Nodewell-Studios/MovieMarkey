// The Stats page's math (the page itself is ui/views/stats.js). Pure functions: no screen,
// nothing saved. Every number is worked out fresh from your Watched list and the movie
// catalog, the same data the Taste tab already uses. No AI.
// Tested in tests/tabs/stats.test.js. The share card (NOD-435) can call computeStats() and
// statsHighlights() directly: they return plain numbers and words, never HTML.
//
// "When" means the moment you marked a movie Watched in MovieMarkey (an entry's `at`).
// Changing the rating later doesn't move it.
//
// If you do this: read `at` as the day you really watched the movie
// Then this happens: a pile of old movies logged in one evening (or brought in from
// Letterboxd) looks like one giant movie marathon. The page says "logged", not "watched",
// for that reason.
import { decadeOf } from "./catalog.js";
import { RATING_ORDER } from "../data/ratings.js";

// Fewer watched movies than this and charts say nothing yet.
export const STATS_MIN = 3;
// How many genres get their own colour in "Genres over time". The rest fold into "Other".
export const GENRE_SERIES = 6;

const DAY = 864e5;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// A time before this isn't a real date (test data and very old imports use tiny numbers),
// so those movies count in the totals but stay out of the charts that need a date.
const FIRST_REAL_DATE = new Date(2000, 0, 1).getTime();
// The length buckets of the "How long your movies run" chart, in minutes.
const RUNTIME_BUCKETS = [
  { label: "Under 90m", max: 89 }, { label: "90–104m", max: 104 }, { label: "105–119m", max: 119 },
  { label: "2h–2h 14m", max: 134 }, { label: "2h 15m–2h 29m", max: 149 }, { label: "2h 30m+", max: Infinity },
];

const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const avgOf = (list, f) => (list.length ? sum(list, f) / list.length : null);
const round1 = (n) => Math.round(n * 10) / 10;
function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
// A day as one whole number (in your own time zone), so "the next day" is always +1,
// even across a clock change.
const dayNumber = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
const dayOf = (at) => dayNumber(new Date(at));
// Weeks start on Monday. Day 0 (Jan 1, 1970) was a Thursday, so Monday is day 4.
const weekOf = (dayNum) => Math.floor((dayNum + 3) / 7);
const dateOfDay = (dayNum) => {
  const u = new Date(dayNum * DAY);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
};
const mondayIndex = (date) => (date.getDay() + 6) % 7; // Monday 0 ... Sunday 6

export function dayLabel(date, withYear = true) {
  return `${MONTHS[date.getMonth()]} ${date.getDate()}${withYear ? `, ${date.getFullYear()}` : ""}`;
}

// Every watched movie we know, as { id, movie, rating (or null), at }.
function watchedList(entries, moviesById) {
  return Object.entries(entries || {})
    .filter(([, e]) => e?.s === "watched")
    .map(([id, e]) => ({ id, movie: moviesById.get(id), rating: typeof e.r === "number" ? e.r : null, at: e.at > 0 ? e.at : 0 }))
    .filter((x) => x.movie);
}

// The years you logged movies in, newest first: the page's "2026 / 2025 / ..." buttons.
export function statsYears(entries) {
  const years = new Set();
  for (const e of Object.values(entries || {})) {
    if (e?.s === "watched" && e.at >= FIRST_REAL_DATE) years.add(new Date(e.at).getFullYear());
  }
  return [...years].sort((a, b) => b - a);
}

// Groups movies by a name (genre, director, actor...) and counts them.
// Each group: { name, count, minutes, rated, avg (plain average of its ratings, or null) }.
function groupBy(list, keysOf) {
  const groups = new Map();
  for (const x of list) {
    for (const key of new Set(keysOf(x))) {
      if (!key) continue;
      const g = groups.get(key) || { name: key, count: 0, minutes: 0, rated: 0, sum: 0 };
      g.count += 1;
      g.minutes += x.movie.runtime || 0;
      if (x.rating != null) {
        g.rated += 1;
        g.sum += x.rating;
      }
      groups.set(key, g);
    }
  }
  return [...groups.values()].map(({ sum: s, ...g }) => ({ ...g, avg: g.rated ? s / g.rated : null }));
}
const byCount = (a, b) => b.count - a.count || (b.avg ?? 0) - (a.avg ?? 0) || a.name.localeCompare(b.name);

// The time buckets of the two month charts.
//   a year  -> its 12 months (months that haven't happened yet are marked `future`)
//   all time -> the last 12 months, ending with this one
function monthBuckets(year, now) {
  const today = new Date(now);
  const first = year != null ? new Date(year, 0, 1) : new Date(today.getFullYear(), today.getMonth() - 11, 1);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(first.getFullYear(), first.getMonth() + i, 1);
    return {
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: MONTHS[d.getMonth()],
      name: `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`,
      year: d.getFullYear(),
      month: d.getMonth(),
      future: d.getTime() > now,
      count: 0, minutes: 0, rated: 0, ratingSum: 0,
    };
  });
}
const monthKey = (at) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

// The longest run of weeks in a row with at least one movie logged, and the run that is
// still going (this week or last week counts as "still going").
function weekStreaks(dated, now) {
  const weeks = [...new Set(dated.map((x) => weekOf(dayOf(x.at))))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let prev = null;
  for (const w of weeks) {
    run = prev !== null && w === prev + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = w;
  }
  const thisWeek = weekOf(dayOf(now));
  const current = prev !== null && thisWeek - prev <= 1 ? run : 0;
  return { best, current };
}

// The calendar: one square per day, in columns of weeks (Monday at the top).
//   a year   -> January 1 to December 31
//   all time -> the last 53 weeks, ending this week
// Each column is 7 cells; a cell is { date, count, future } or null (outside the range).
function calendar(dated, year, now) {
  const counts = new Map();
  for (const x of dated) {
    const d = dayOf(x.at);
    counts.set(d, (counts.get(d) || 0) + 1);
  }
  const today = dayOf(now);
  let from;
  let to;
  if (year != null) {
    from = dayNumber(new Date(year, 0, 1));
    to = dayNumber(new Date(year, 11, 31));
  }
  else {
    to = today + (6 - mondayIndex(new Date(now)));
    from = to - 53 * 7 + 1;
  }
  const start = from - mondayIndex(dateOfDay(from));
  const weeks = [];
  let max = 0;
  let activeDays = 0;
  for (let d = start; d <= to; d += 7) {
    const col = [];
    for (let i = 0; i < 7; i += 1) {
      const n = d + i;
      if (n < from || n > to) {
        col.push(null);
        continue;
      }
      const count = counts.get(n) || 0;
      if (count) {
        activeDays += 1;
        max = Math.max(max, count);
      }
      col.push({ date: dateOfDay(n), count, future: n > today });
    }
    weeks.push(col);
  }
  // Where each month's name goes: above the column holding its first day.
  const monthMarks = [];
  weeks.forEach((col, i) => {
    const first = col.find((c) => c && c.date.getDate() === 1);
    if (first) monthMarks.push({ week: i, label: MONTHS[first.date.getMonth()] });
  });
  return { weeks, max, activeDays, monthMarks };
}

// Genres over time: for each month bucket, how many movies of each of your top genres.
// A movie with three genres counts a third toward each, so a month's bar adds up to the
// number of movies in it.
//
// If you do this: count a three-genre movie three times
// Then this happens: the bar for a month with 4 movies stands 12 tall, and doesn't match
// the "movies per month" chart right above it.
function genresOverTime(dated, buckets, genres) {
  const keys = genres.slice(0, GENRE_SERIES).map((g) => g.name);
  const own = new Set(keys);
  const at = new Map(buckets.map((b, i) => [b.key, i]));
  const periods = buckets.map((b) => ({ key: b.key, label: b.label, name: b.name, future: b.future, total: 0, parts: Object.fromEntries(keys.map((k) => [k, 0])), other: 0 }));
  for (const x of dated) {
    const i = at.get(monthKey(x.at));
    const gs = x.movie.genres || [];
    if (i === undefined || !gs.length) continue;
    periods[i].total += 1;
    for (const g of gs) {
      if (own.has(g)) periods[i].parts[g] += 1 / gs.length;
      else periods[i].other += 1 / gs.length;
    }
  }
  return { keys, hasOther: periods.some((p) => p.other > 0.001), periods };
}

// ---- over time ----------------------------------------------------------
function overTime({ everything, dated, year, now }) {
  const months = monthBuckets(year, now);
  const monthAt = new Map(months.map((m, i) => [m.key, i]));
  for (const x of dated) {
    const m = months[monthAt.get(monthKey(x.at))];
    if (!m) continue;
    m.count += 1;
    m.minutes += x.movie.runtime || 0;
    if (x.rating != null) {
      m.rated += 1;
      m.ratingSum += x.rating;
    }
  }
  for (const m of months) {
    m.avg = m.rated ? m.ratingSum / m.rated : null;
    delete m.ratingSum;
  }

  const perYear = new Map();
  for (const x of everything.filter((e) => e.at >= FIRST_REAL_DATE)) {
    const y = new Date(x.at).getFullYear();
    const row = perYear.get(y) || { year: y, count: 0, minutes: 0 };
    row.count += 1;
    row.minutes += x.movie.runtime || 0;
    perYear.set(y, row);
  }
  const years = [...perYear.values()].sort((a, b) => a.year - b.year);

  const weekdays = WEEKDAYS.map((name) => ({ name, count: 0 }));
  for (const x of dated) weekdays[mondayIndex(new Date(x.at))].count += 1;

  // How many movies a month, over the months you've been logging (in the range).
  let pace = null;
  if (dated.length) {
    const first = new Date(Math.min(...dated.map((x) => x.at)));
    const end = year != null && year < new Date(now).getFullYear() ? new Date(year, 11, 31) : new Date(now);
    const span = Math.max(1, (end.getFullYear() - first.getFullYear()) * 12 + end.getMonth() - first.getMonth() + 1);
    pace = round1(dated.length / span);
  }
  return { months, years, weekdays, pace, ...busiest(dated) };
}

// The busiest month and day ever in the range (not just the 12 on the chart).
function busiest(dated) {
  const monthCounts = new Map();
  const dayCounts = new Map();
  for (const x of dated) {
    const mk = monthKey(x.at);
    monthCounts.set(mk, (monthCounts.get(mk) || 0) + 1);
    const d = dayOf(x.at);
    dayCounts.set(d, (dayCounts.get(d) || 0) + 1);
  }
  const top = (map) => [...map].reduce((best, [k, n]) => (!best || n > best[1] || (n === best[1] && k > best[0]) ? [k, n] : best), null);
  const bm = top(monthCounts);
  const bd = top(dayCounts);
  const busiestMonth = bm ? { name: `${MONTHS_LONG[Number(bm[0].slice(5)) - 1]} ${bm[0].slice(0, 4)}`, count: bm[1] } : null;
  const busiestDay = bd && bd[1] >= 2 ? { date: dateOfDay(bd[0]), count: bd[1] } : null;
  return { busiestMonth, busiestDay };
}

// ---- what you watch -----------------------------------------------------
function whatYouWatch(watched) {
  const genres = groupBy(watched, (x) => x.movie.genres || []).sort(byCount);
  // Each genre's share of your movies, splitting a multi-genre movie evenly.
  const weight = new Map();
  for (const x of watched) for (const g of x.movie.genres || []) weight.set(g, (weight.get(g) || 0) + 1 / x.movie.genres.length);
  const weightTotal = sum([...weight.values()], (n) => n) || 1;
  for (const g of genres) g.share = (weight.get(g.name) || 0) / weightTotal;

  const directors = groupBy(watched, (x) => [x.movie.director]).filter((d) => d.name !== "Unknown").sort(byCount);
  const actors = groupBy(watched, (x) => (x.movie.cast || []).slice(0, 4)).sort(byCount);

  const decades = groupBy(watched.filter((x) => x.movie.year > 0), (x) => [decadeOf(x.movie.year)])
    .sort((a, b) => a.name.localeCompare(b.name));

  const ageCounts = new Map();
  for (const x of watched) {
    const r = x.movie.rating || "NR";
    ageCounts.set(r, (ageCounts.get(r) || 0) + 1);
  }
  const ages = [...RATING_ORDER, "NR"].filter((r) => ageCounts.has(r)).map((r) => ({ name: r, count: ageCounts.get(r) }));
  return { genres, directors, actors, directorCount: directors.length, decades, ages };
}

// ---- how long -----------------------------------------------------------
function howLong(timed, minutes) {
  const runtimeBuckets = RUNTIME_BUCKETS.map((b) => ({ label: b.label, count: 0 }));
  for (const x of timed) runtimeBuckets[RUNTIME_BUCKETS.findIndex((b) => x.movie.runtime <= b.max)].count += 1;
  const pick = (list, score) => list.reduce((best, x) => (best === null || score(x) > score(best) ? x : best), null);
  const longest = pick(timed, (x) => x.movie.runtime);
  const shortest = timed.length > 1 ? pick(timed, (x) => -x.movie.runtime) : null;
  return {
    buckets: runtimeBuckets,
    avg: timed.length ? Math.round(minutes / timed.length) : null,
    median: median(timed.map((x) => x.movie.runtime)),
    longest: longest ? { id: longest.id, title: longest.movie.title, runtime: longest.movie.runtime } : null,
    shortest: shortest ? { id: shortest.id, title: shortest.movie.title, runtime: shortest.movie.runtime } : null,
  };
}

// ---- how you rate -------------------------------------------------------
function howYouRate(rated, genres, avg) {
  const histogram = Array(10).fill(0);
  for (const x of rated) histogram[Math.min(9, Math.max(0, Math.round(x.rating * 2) - 1))] += 1;
  // Kindest to and toughest on: genres with at least 3 ratings, so one movie can't decide it.
  const judged = genres.filter((g) => g.rated >= 3).sort((a, b) => b.avg - a.avg || b.rated - a.rated);
  const kindest = judged.length >= 2 ? judged[0] : null;
  const toughest = judged.length >= 2 && judged.at(-1).avg < judged[0].avg ? judged.at(-1) : null;
  return { histogram, avg, kindest, toughest };
}

// entries: your { movieId: { s, r, at } }. moviesById: Map of every movie.
// year: a number for one year's stats, or null for all time.
export function computeStats(entries, moviesById, { now = Date.now(), year = null } = {}) {
  const everything = watchedList(entries, moviesById);
  const inRange = year == null ? () => true
    : ((start, end) => (x) => x.at >= start && x.at < end)(new Date(year, 0, 1).getTime(), new Date(year + 1, 0, 1).getTime());
  const watched = everything.filter(inRange);
  const dated = watched.filter((x) => x.at >= FIRST_REAL_DATE);
  const rated = watched.filter((x) => x.rating != null);
  const timed = watched.filter((x) => x.movie.runtime > 0);

  const minutes = sum(timed, (x) => x.movie.runtime);
  const avg = avgOf(rated, (x) => x.rating);
  const time = overTime({ everything, dated, year, now });
  const what = whatYouWatch(watched);

  // How old a movie usually is when you get to it (years between release and logging).
  const aged = dated.filter((x) => x.movie.year > 0);
  const movieAge = aged.length ? Math.max(0, Math.round(median(aged.map((x) => new Date(x.at).getFullYear() - x.movie.year)))) : null;

  return {
    year,
    count: watched.length,
    datedCount: dated.length,
    ratedCount: rated.length,
    minutes,
    hours: Math.round(minutes / 60),
    days: round1(minutes / 1440),
    avg,
    pace: time.pace,
    months: time.months,
    years: time.years,
    calendar: calendar(dated, year, now),
    genreTime: genresOverTime(dated, time.months, what.genres),
    weekdays: time.weekdays,
    busiestMonth: time.busiestMonth,
    busiestDay: time.busiestDay,
    streak: weekStreaks(dated, now),
    ...what,
    runtimes: howLong(timed, minutes),
    ratings: howYouRate(rated, what.genres, avg),
    movieAge,
  };
}

// The page's headlines: the few findings worth saying out loud, as short plain words.
// Each: { key, label, value, note }. Also what the share card will print.
export function statsHighlights(s) {
  const out = [];
  const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
  if (s.genres[0]) out.push({ key: "genre", label: "Most watched genre", value: s.genres[0].name,
    note: `${plural(s.genres[0].count, "movie")}, ${Math.round(s.genres[0].share * 100)}% of your watching` });
  if (s.busiestMonth && s.busiestMonth.count >= 2) out.push({ key: "month", label: "Biggest month", value: s.busiestMonth.name, note: `${plural(s.busiestMonth.count, "movie")} logged` });
  const d = s.directors[0];
  if (d && d.count >= 2) out.push({ key: "director", label: "Most watched director", value: d.name, note: `${plural(d.count, "movie")}${d.avg != null ? `, ${d.avg.toFixed(1)}★ average` : ""}` });
  const a = s.actors[0];
  if (a && a.count >= 2) out.push({ key: "actor", label: "Most watched actor", value: a.name, note: `${plural(a.count, "movie")}${a.avg != null ? `, ${a.avg.toFixed(1)}★ average` : ""}` });
  const day = [...s.weekdays].sort((x, y) => y.count - x.count)[0];
  if (day && day.count >= 2 && s.datedCount >= 5) out.push({ key: "weekday", label: "Movie day", value: `${day.name}s`,
    note: `${Math.round((day.count / s.datedCount) * 100)}% of your movies are logged on a ${day.name}` });
  if (s.streak.best >= 2) out.push({ key: "streak", label: "Longest streak", value: `${s.streak.best} weeks`,
    note: s.streak.current >= 2 ? `${s.streak.current} weeks in a row right now` : "in a row with a movie logged" });
  if (s.busiestDay) out.push({ key: "day", label: "Biggest day", value: dayLabel(s.busiestDay.date), note: `${plural(s.busiestDay.count, "movie")} logged in one day` });
  if (s.ratings.kindest && s.ratings.toughest) out.push({ key: "kind", label: "Kindest to", value: s.ratings.kindest.name,
    note: `${s.ratings.kindest.avg.toFixed(1)}★ average. Toughest on ${s.ratings.toughest.name} (${s.ratings.toughest.avg.toFixed(1)}★)` });
  if (s.movieAge != null && s.datedCount >= 5) out.push({ key: "age", label: "Typical movie age",
    value: s.movieAge === 0 ? "Brand new" : `${s.movieAge} year${s.movieAge === 1 ? "" : "s"} old`, note: "when you get around to it" });
  return out;
}
