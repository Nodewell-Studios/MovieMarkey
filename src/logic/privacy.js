// What a viewer sees of a friend's watched movies, reviews included.
// Rule (Titus, Dec 13, NOD-479): friends can read ALL of each other's reviews, whether or
// not they've watched that movie. Only friends: the database refuses reviews to anyone
// else, and to anyone who is blocked (reviews policy "read if friend", migration 0024).
//
// If you do this: show a review here without the person being a friend
// Then this happens: nothing, the database never sends it. This file only shapes what came back.

// friendReviews: { movieId: { text, at } }
export function friendView(friendEntries, friendReviews) {
  const rows = [];
  for (const [movieId, e] of Object.entries(friendEntries || {})) {
    if (e?.s !== "watched") continue;
    const review = friendReviews?.[movieId]?.text || "";
    rows.push({
      movieId,
      rating: typeof e.r === "number" ? e.r : null,
      at: e.at || 0,
      hasReview: Boolean(review),
      review: review || null,
    });
  }
  rows.sort((a, b) => b.at - a.at);
  return { rows, readable: rows.filter((r) => r.hasReview).length };
}
