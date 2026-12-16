// For You's weights: how much each signal counts (logic/for-you/recommend.js, logic/for-you/recommend-tilts.js).
// How much each signal counts. Change these to tune the recommendations, then check the
// change with the test lab (`npm run lab`, or the "For You lab" check on a pull request).
// Dec 2026 lab runs (NOD-469), with the real TMDB scores: genre 0.6->0.85, genreMix 0.25->0.13,
// director 0.8->0.6, actor 0.5->0.6, age 0.3->0.4, wellKnown 1->0.5, quality 0.3->1,
// proof.genreMix 1->1.5. Famous now counts half as much, and a badly rated movie sinks more.
export const WEIGHTS = {
  starterLove: 1.0,     // a genre you said you love counts like one movie rated 1 star above your average
  starterSkip: -1.5,    // a genre you said you skip counts like one movie rated 1.5 stars below
  starterEra: 0.8,      // same idea for "newer movies" or "classics"
  genre: 0.85,
  genreMix: 0.13,       // the exact mix counts too: "Animation + Family + Comedy" beats plain "Comedy" for a Pixar fan
  director: 0.6,
  actor: 0.6,
  decade: 0.3,
  ageRating: 0.4,       // G, PG, PG-13, R: love mostly PG movies and R-rated ones sink a little
  wellKnown: 0.5,       // up to this many stars for a famous movie (earlier in the catalog = better known)
  quality: 1.0,         // stars lost per TMDB point BELOW the usual score for its genres, at most 2 points (logic/for-you/quality.js)
  neutral: 3,           // a new person's ratings are compared with 3 stars...
  neutralFor: 6,        // ...which counts like 6 ratings, so it fades as your own average takes over
  // "Proof needed": how many average-rated movies each group is assumed to already have.
  // Higher = one lucky movie counts less.
  proof: { genre: 1, genreMix: 1.5, director: 2, actor: 3, decade: 4, ageRating: 3 },
  social: 1.6,
  sentByFriend: 0.5,
  notInterested: -1.0,  // a Not interested movie counts like a rating 1 star below your average...
  notInterestedWeight: 0.5, // ...but only half as much as a real rating
  notInterestedSink: 4, // and the movie itself loses this many stars of rank: it sinks far down, but stays in the list
  reviewedWeight: 1.5,  // a rated movie you also wrote a review for counts one and a half times (you cared enough to write)
  unknownFriend: 0.15,  // weight for a friend whose taste match we can't work out yet
  trustAfter: 5,        // shared ratings before a friend's match is half-trusted
  // NOD-529 (the design panel's "Anchored Residuals" ideas, NOD-512). See tasteTilts() below.
  band: 0.3,            // stars lost per tenfold of votes a movie is outside your usual fame...
  bandFloor: 0.6,       // ...at most this many
  bandProof: 5,         // your usual fame starts at the list's middle, as if from this many movies
  usualKnown: 0.6,      // a person whose movies are this well known (or more) gets the full wellKnown weight
  exposure: 0.8,        // stars for a genre you watch far more of than most movies are
  exposureProof: 5,
  starterEraDrop: 0.4,  // stars lost by a movie outside the era you picked ("newer movies" or "classics")
  gem: 0.15,            // stars for your best few hidden gems (in a genre you like) while you're new...
  gemFor: 3,            // ...fading as you rate: half at this many ratings
  gemSlots: 3,          // how many gems get it
};
