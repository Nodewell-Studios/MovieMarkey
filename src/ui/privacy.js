// "What we store": a plain list of everything MovieMarkey saves, and what it doesn't.
import { ICONS, markey, esc } from "./dom.js";

export function privacyView(ui) {
  return `<div class="sheet-bg" data-action="close"></div>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="privacy-title">
    <button class="x" data-action="close" aria-label="Close">${ICONS.close}</button>
    <div class="says">${markey("happy", 56)}<h2 id="privacy-title">What we store</h2></div>
    <p>MovieMarkey only keeps things to do with movies.</p>
    <h3>Saved about you</h3>
    <ul class="plain">
      <li>Movies you mark Watched or Marked, and when</li>
      <li>Your ratings and reviews</li>
      <li>Your diary: the day you watched each movie (you can change it), and any rewatches you log, each with its day and stars</li>
      <li>Who you've added as a friend or ignored, recommendations you send, and which ones you dismissed</li>
      <li>Movie notes: the short replies you write under a movie a friend sent you (or one you sent them). Only the two of you can read them, and you can delete yours.</li>
      <li>Reactions: the 🍿, 😂 or 😱 you tap on a friend's rating, mark or review (which movie, which emoji, when), and the ones friends tap on yours.
        Only you and that friend see a reaction, and either of you can take it away.</li>
      <li>People you block, and when. Only you see your list, and they aren't told</li>
      <li>Movies you marked Not interested</li>
      <li>Your settings: exclude lists, age-rating limit, whether unrated movies are hidden too, whether excluded movies are hidden from Search too,
        who can see your profile, whether people can find you by name, and which kinds of notification you get in the bell</li>
      <li>Your taste page: what you write there (your tagline and your about text), your favourite four, your accent colour, which sections you show,
        the badges you've earned (and when, and when your badges were first worked out), and the up to 3 you've equipped</li>
      <li>If you brought your data over from the old MovieMarkey: the taste summary Markey wrote for you there, and when it was written</li>
      <li>Your taste starter (genres you love or skip), if you fill it in</li>
      <li>Getting started: when you joined, whether you've closed the welcome card and the friends tip, whether you finished or skipped Markey's tutorial,
        and whether you skipped the quick start</li>
      <li>Left over from Markey's AI, which is switched off here: if you ever used it, how many times you asked it on one day and the picks it gave you.
        Nothing new is saved for it.</li>
      <li>Your display name and email, and your profile picture, so friends know who you are and you can sign in.
        The name starts as the one from Google (or the one you typed) and you can change it in Edit profile. The picture is your Google photo,
        a drawn movie picture you pick (only its name, like "popcorn", is saved), or just your initial. You can't upload photos, so no picture of you is ever stored unless Google gave one.
        Also when your account was made and when you last signed in</li>
      <li>For each device you're signed in on: when you signed in, and the IP address and browser it signed in from.
        Supabase, which runs our sign-in, keeps this so you stay signed in. Signing out or deleting your account deletes it.</li>
      <li>If you turn on two-step sign-in (2FA): the secret your authenticator app uses to make its codes. Turning it off deletes it</li>
      <li>Your lists: each list's name, when you made it, and which movies are on it (with when each was added)</li>
      <li>Movie nights: the movie, the day and time, your note, which friends you invited and their answers (Going or Can't make it), and what's written in the night's chat</li>
      <li>Your public profile link, only if you turn it on: the name at the end of the link, and a copy of what it shows (your favourite four, top 3 genres,
        equipped badges, accent colour and how many movies you've watched). Turning it off deletes it.</li>
      <li>Phone pop-ups, only on devices you turn them on for: each device's push address and its public lock keys, and when you turned it on.
        Nothing about you or your movies is in them. Turning pop-ups off, signing out on that device or deleting your data removes it.
        We also note which pop-ups were already sent, for 30 days, so none pops up twice.</li>
      <li>Feedback you send the MovieMarkey team, only if you send it: your stars for MovieMarkey, what you wrote, and when. Messages from Contact us,
        only if you send them: the type you picked (Bug, Suggestion, Question or Other), what you wrote, and when.
        Each also carries a note that it came from the website. Only the team reads it, to decide what to build or fix next.</li>
      <li>Roku TVs you link: a scrambled copy of each TV's key, and when it was linked and last used.
        While you're linking a TV: the code on its screen and which account typed it in, deleted once the TV is linked (a code nobody finishes runs out after 15 minutes)</li>
      <li>To stop anyone flooding the site: a count of how many asks your account (or a TV asking for a link code,
        its internet address) made in the last few minutes, saved under a scrambled key that can't be turned back into the account or address.
        A count is cleared the first time anyone uses MovieMarkey after it is an hour old</li>
      <li>Everything above is saved with when it was made or last changed.</li>
    </ul>
    <h3>Shared, not tied to you</h3>
    <ul class="plain"><li>Movies people add, and posters, overviews and cast from TMDB. With movies you add, we keep that it was you who added them.</li></ul>
    <h3>On this device only</h3>
    <ul class="plain">
      <li>Sound volume and mute, Reduce animations and the theme you picked</li>
      <li>Your Browsing settings: which tab MovieMarkey opens on, whether the billboard plays by itself, poster previews, keyboard shortcuts,
        how you sort your Library (if you asked it to remember), your text size, whether the top tabs are folded away,
        which celebrations you've already seen, and whether starter tips are on and which ones you've already seen</li>
      <li>Your last 5 searches, so you can run them again. They stay in this browser, and Clear on the Search tab or signing out forgets them.</li>
      <li>Which notifications in the bell you've already seen, and who you've sent a friend request to (so the bell can tell you when they accept). Signing out forgets it.</li>
      <li>A copy of your own movies, ratings, reviews and settings, and posters you've seen, so the app opens with no internet.
        Marks made offline wait here until you're back online. Signing out forgets it.</li>
      <li>Whether we've asked you for feedback, and if you said Not now or Don't ask again, so we don't keep asking.</li>
      <li>The cast awards of the last 150 movies you opened, for up to 30 days, so they show at once next time. They are public movie facts.</li>
      <li>In this browser tab only: who sent the link, if you open a friend link before signing in; which movie to show, if you open a shared movie link,
        until the movie opens; and, if you are asked to sign in again to delete your account, that you were (for up to 15 minutes).</li>
    </ul>
    <h3>Never saved</h3>
    <ul class="plain">
      <li>No phone number, birthday or location</li>
      <li>No ads, tracking or analytics</li>
    </ul>
    <h3>Who sees what</h3>
    <ul class="plain">
      <li>Friends (people you've both added) see your taste page (what you write there too), your badges, your ratings,
        what you've watched and your diary (the days you watched and rewatched). People you're linked to by a request or a friend link see your name and photo.
        The record a friend's app downloads to show all that also holds when you joined and the getting-started notes above. No screen shows those to them.</li>
      <li>Only you see your settings (exclude lists, age-rating limit and filters), your taste starter, your Not interested list,
        whose friend requests you ignored and which recommendations you dismissed. Friends never get them. The database keeps them apart, not just the page.
        Your other settings (who can see your profile, finding you by name, which bell notifications you get) are in the record friends see.</li>
      <li>People can find you by searching your name on the Friends tab only if you turn on "Let people find me by name" in Settings. It's off unless you do,
        and the search shows only your name and photo.</li>
      <li>Someone you block sees nothing of you, not even your name, can't find you or send you a request, and isn't told.
        One exception: if your public profile link is on and they have it, it still opens for them, as it does for anyone. Turn the link off or change its name to stop that.</li>
      <li>Your reviews show to all your friends, whether or not they've watched that movie. People who aren't your friends never see your movies,
        ratings or reviews, whatever your settings. The database itself enforces this, not just the page.</li>
      <li>Your lists show to your friends, and to nobody else.</li>
      <li>Your public profile link is off unless you turn it on. Then anyone with the link, even without an account, sees your first name, favourite four,
        top 3 genres, equipped badges and how many movies you've watched. Never your ratings, reviews, Library, friends, full name, photo or email. Nobody can list or search public profiles.</li>
      <li>A movie night, its guest list and its chat show only to the host and the friends invited to it. Nights you host are erased a day after they happen, the next time you open MovieMarkey.</li>
      <li>Nothing is sent to any AI.</li>
      <li>Your browser loads posters from TMDB, so TMDB sees your IP address.</li>
      <li>MovieMarkey's owner can see everything stored here, like any website owner. Full details: <a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</li>
    </ul>
    <h3>Your copy</h3>
    <p class="sub">Copy everything saved about you, as text. Useful for keeping a backup.</p>
    <button class="btn sm" data-action="export">Copy my data</button>
    ${ui.exportText ? `<label class="h3" for="export-text">Couldn't copy automatically. Select it all and copy:</label>
      <textarea id="export-text" rows="8" readonly>${esc(ui.exportText)}</textarea>` : ""}
  </div>`;
}
