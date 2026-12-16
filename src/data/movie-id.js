// How a movie's id is made from its title and year. It lives in src/data because the movie
// lists there need it, and data never imports from logic. src/logic/catalog.js re-exports it.

// "Spider-Man: Into the Spider-Verse", 2018 -> "spider-man-into-the-spider-verse-2018"
export function makeMovieId(title, year) {
  const slug = String(title)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return year ? `${slug}-${year}` : slug;
}
