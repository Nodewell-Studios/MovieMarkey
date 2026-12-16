// Small lines of text on the movie page that are worked out, not just printed.
// Plain functions, tested in tests/app/movie-trailer-and-links.test.js.

// Your rating next to your friends' average: "Half a star above your friends".
export function vsFriendsText(mine, avg, n) {
  if (!mine || !n) return "";
  const who = n === 1 ? "your friend's rating" : "your friends' average";
  const gap = Math.round((mine - avg) * 2) / 2; // to the nearest half star
  if (!gap) return `Right in line with ${who} (★ ${avg.toFixed(1)})`;
  const size = Math.abs(gap) === 0.5 ? "Half a star" : Math.abs(gap) === 1 ? "1 star" : `${Math.abs(gap)} stars`;
  return `${size} ${gap > 0 ? "above" : "below"} ${who} (★ ${avg.toFixed(1)})`;
}

// "Press play now and the credits roll around 11:40 PM": the runtime added to the time
// right now, to the nearest 5 minutes.
export function endsAround(runtime, now = Date.now()) {
  if (!(runtime > 0)) return "";
  const five = 5 * 60000;
  return clock().format(Math.round((now + runtime * 60000) / five) * five);
}
// The browser's clock writer ("11:40 PM", or "23:40" where that's how it's written), made
// once and kept. Making it is the slow part: about 35 ms on an old iPhone the first time.
//
// If you do this: call toLocaleTimeString() each time instead (it used to)
// Then this happens: the first movie you open pays for that inside its own draw.
let made = null;
const clock = () => (made ||= new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }));
// Called once while the page is idle (ui/movie-page/sheet-later.js), so no tap waits for it.
export function warmClock() {
  try {
    clock();
  } catch { /* no clock: endsAround says so when it's asked */ }
}
