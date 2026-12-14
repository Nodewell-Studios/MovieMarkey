// "What we store": a plain list of everything MovieMarkey saves, and what it doesn't.
import { ICONS, markey, esc } from "./dom.js";

export function privacyView(ui, web = false) {
  return `<div class="sheet-bg" data-action="close"></div>
  <article class="sheet" role="dialog" aria-modal="true" aria-labelledby="privacy-title">
    <button class="x" data-action="close" aria-label="Close">${ICONS.close}</button>
    <div class="says">${markey("happy", 56)}<h2 id="privacy-title">What we store</h2></div>
    <p>MovieMarkey only keeps things to do with movies.</p>
    <h3>Saved about you</h3>
    <ul class="plain">
      <li>Movies you mark Watched or Marked, and when</li>
      <li>Your ratings and reviews</li>
      <li>Your diary: the day you watched each movie (you can change it), and any rewatches you log, each with its day and stars</li>
      <li>Who you've added as a friend or ignored, recommendations you send, and which ones you dismissed</li>
      ${web ? "<li>Movie notes: the short replies you write under a movie a friend sent you (or one you sent them). Only the two of you can read them, and you can delete yours.</li>" : ""}
      ${web ? "<li>Reactions: the 🍿, 😂 or 😱 you tap on a friend's rating, mark or review (which movie, which emoji, when), and the ones friends tap on yours. Only you and that friend see a reaction, and either of you can take it away.</li>" : ""}
      ${web ? "<li>People you block, and when. Only you see your list, and they aren't told</li>" : ""}
      <li>Movies you marked Not interested</li>
      <li>Your settings: exclude lists, age-rating limit and who can see your profile${web ? ", whether people can find you by name, and which kinds of notification you get in the bell" : ""}</li>
      <li>Your taste page: what you write there, your favourite four, your accent colour, which sections you show, the badges you've earned (and when), and the up to 3 you've equipped</li>
      ${web ? "" : "<li>Your taste summary, if you ask Markey for one, and your saved Ask Markey picks</li>"}
      <li>Your taste starter (genres you love or skip), if you fill it in</li>
      <li>Which tips you've closed, whether you finished Markey's tutorial, and whether you skipped the quick start${web ? "" : ", and how many times you used Markey today (for the daily limit)"}</li>
      ${web ? "<li>Your display name and email, and your profile picture, so friends know who you are and you can sign in. The name starts as the one from Google (or the one you typed) and you can change it in Edit profile. The picture is your Google photo, a drawn movie picture you pick (only its name, like \"popcorn\", is saved), or just your initial. You can't upload photos, so no picture of you is ever stored unless Google gave one</li>" : ""}
      ${web ? "<li>If you sign in with your email: your password, only as a scrambled copy that can check it but never be read back</li>" : ""}
      ${web ? "<li>If you turn on two-step sign-in (2FA): the secret your authenticator app uses to make its codes. Turning it off deletes it</li>" : ""}
      ${web ? "<li>Your lists: each list's name, when you made it, and which movies are on it (with when each was added)</li>" : ""}
      ${web ? "<li>Movie nights: the movie, the day and time, your note, which friends you invited and their answers (Going or Can't make it), and what's written in the night's chat</li>" : ""}
      ${web ? "<li>Old challenges, from before Challenges was removed in December 2026: what counted, how many movies, the days and the name, who was invited and whether they joined, and each person's count. Nothing new is added. Delete my data erases yours</li>" : ""}
      ${web ? "<li>Your public profile link, only if you turn it on: the name at the end of the link, and a copy of what it shows (your favourite four, top 3 genres, equipped badges, accent colour and how many movies you've watched). Turning it off deletes it.</li>" : ""}
      ${web ? "<li>Phone pop-ups, only on devices you turn them on for: each device's push address and its public lock keys, and when you turned it on. Nothing about you or your movies is in them. Turning pop-ups off, signing out on that device or deleting your data removes it.</li>" : ""}
      ${web ? "<li>Feedback you send the MovieMarkey team, only if you send it: your stars for MovieMarkey, what you wrote, and when. Messages from Contact us, only if you send them: the type you picked (Bug, Suggestion, Question or Other), what you wrote, and when. Only the team reads it, to decide what to build or fix next.</li>" : ""}
      ${web ? "<li>Roku TVs you link: a scrambled copy of each TV's key, and when it was linked and last used</li>" : ""}
      ${web ? "<li>To stop anyone flooding the site: a count of how many asks your account (or a TV asking for a link code, its internet address) made in the last few minutes, saved under a scrambled key that can't be turned back into the account or address. Erased within about an hour</li>" : ""}
    </ul>
    <h3>Shared, not tied to you</h3>
    <ul class="plain"><li>${web ? "Movies people add, and posters, overviews and cast from TMDB" : "Movies people add, and overviews and cast that Markey looks up"}</li></ul>
    <h3>On this device only</h3>
    <ul class="plain">
      <li>Sound volume, mute, Reduce animations and the theme you picked</li>
      <li>Your Browsing settings: which tab MovieMarkey opens on, whether the billboard plays by itself, poster previews, keyboard shortcuts, how you sort your Library (if you asked it to remember), your text size, and whether starter tips are on and which ones you've already seen</li>
      <li>Your last 5 searches, so you can run them again. They stay in this browser, and Clear on the Search tab${web ? " or signing out" : ""} forgets them.</li>
      <li>Which notifications in the bell you've already seen, and who you've sent a friend request to (so the bell can tell you when they accept). ${web ? "Signing out forgets it." : "It stays in this browser."}</li>
      ${web ? "<li>A copy of your own movies, ratings, reviews and settings, and posters you've seen, so the app opens with no internet. Marks made offline wait here until you're back online. Signing out forgets it.</li>" : ""}
      ${web ? "<li>Whether we've asked you for feedback, and if you said Not now or Don't ask again, so we don't keep asking.</li>" : ""}
      <li>Guess the movie, the daily game: your guesses from the last 30 days, your streak and how many games you've won. They stay in this browser and are never sent to us.</li>
    </ul>
    <h3>Never saved</h3>
    <ul class="plain">
      ${web ? "<li>No phone number, birthday or location</li>" : `<li>No email, phone number or location</li>
      <li>Your name and photo come from your sign-in each time the page opens. They're never saved.</li>`}
      <li>No ads, tracking or analytics</li>
    </ul>
    <h3>Who sees what</h3>
    <ul class="plain">
      ${web ? `<li>Friends (people you've both added) see your taste page (what you write there too), your badges, your ratings, what you've watched and your diary (the days you watched and rewatched). People you're linked to by a request or a friend link see your name and photo.</li>
      <li>Only you see your settings (exclude lists, age-rating limit and filters), your taste starter, your Not interested list, whose friend requests you ignored and which recommendations you dismissed. Friends never get them. The database keeps them apart, not just the page. Your other settings (who can see your profile, finding you by name, which bell notifications you get) are in the record friends see.</li>
      <li>People can find you by searching your name on the Friends tab only if you turn on "Let people find me by name" in Settings. It's off unless you do, and the search shows only your name and photo.</li>
      <li>Someone you block sees nothing of you, not even your name, can't find you or send you a request, and isn't told.</li>
      <li>Your reviews show to all your friends, whether or not they've watched that movie. People who aren't your friends never see your movies, ratings or reviews, whatever your settings. The database itself enforces this, not just the page.</li>
      <li>Your lists show to your friends, and to nobody else.</li>
      <li>Your public profile link is off unless you turn it on. Then anyone with the link, even without an account, sees your first name, favourite four, top 3 genres, equipped badges and how many movies you've watched. Never your ratings, reviews, Library, friends, full name, photo or email. Nobody can list or search public profiles.</li>
      <li>A movie night, its guest list and its chat show only to the host and the friends invited to it. Nights you host are erased a day after they happen, the next time you open MovieMarkey.</li>
      <li>Nothing is sent to any AI.</li>
      <li>Your browser loads posters from TMDB, so TMDB sees your IP address.</li>
      <li>MovieMarkey's owner can see everything stored here, like any website owner. Full details: <a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</li>` : `<li>Friends (people you've both added) see your taste page (what you write there too), your badges, your ratings, what you've watched and your diary (the days you watched and rewatched). Everyone else on the page sees your name, so they can add you.</li>
      <li>Your reviews show to your friends, whether or not they've watched that movie.</li>
      <li>When you tap a Markey button, the movies and ratings it needs are sent to Claude to answer.</li>
      <li>The page's owner can see everything stored here, like any website owner.</li>
      <li>Friends are invited as Editors so they can save their own movies. Editors can also change the page itself, so only invite people you trust.</li>`}
    </ul>
    <h3>Your copy</h3>
    <p class="sub">${web ? "Copy everything saved about you, as text. Useful for keeping a backup." : "Copy everything saved about you, as text. Useful for keeping a backup, or moving to MovieMarkey's own website later."}</p>
    <button class="btn sm" data-action="export">Copy my data</button>
    ${ui.exportText ? `<label class="h3" for="export-text">Couldn't copy automatically. Select it all and copy:</label>
      <textarea id="export-text" rows="8" readonly>${esc(ui.exportText)}</textarea>` : ""}
  </article>`;
}
