// Every screen's own taps and forms, wired up once at start-up. The order matters in two places:
// bindLibrary goes before bindEvents, and the pages that read the address (series, lists,
// marathon) before app.js starts listening for hashchange.
//
// If you do this: move bindEvents above bindLibrary
// Then this happens: Esc closes the open movie first, and Library's own Esc never sees it open.
import { bindEvents } from "../events.js";
import { bindLibrary } from "../library-events.js";
import { bindMyProfile } from "../settings/my-profile.js";
import { bindRails } from "../rails.js";
import { bindLaterKeys } from "../later-rows.js";
import { bindBillboard } from "../billboard.js";
import { bindHome } from "../home-events.js";
import { bindRecentSearches } from "../recent-searches.js";
import { bindSearchEvents } from "../search-events.js";
import { bindNights } from "../nights.js";
import { bindChrome } from "./chrome.js";
import { bindFriendsEvents } from "../friends-events.js";
import { bindBell } from "../bell.js";
import { bindPerson } from "../person-events.js";
import { bindSeries } from "../series/series-events.js";
import { bindMarathon } from "../marathon-events.js";
import { bindLetterboxd } from "../letterboxd/letterboxd.js";
import { bindContact } from "../contact.js"; // "Contact us" form (NOD-468)
import { bindFeedback } from "../feedback.js"; // "How's MovieMarkey treating you?" (NOD-458)
import { bindHoverPreview } from "../hover-preview.js";
import { bindStats } from "../stats-events.js";
import { bindShareCard } from "../share-card/share-card-events.js";
import { bindLists } from "../lists.js";
import { bindReactions } from "../reactions.js"; // 🍿😂😱 on friends' updates
import { bindDiary } from "../diary-events.js";
import { bindPublicProfile } from "../settings/public-profile.js"; // Settings → Privacy → Public profile link (NOD-443)
import { bindSignIn } from "../sign-in/signin-events.js"; // email + password and the 2FA code at sign-in (NOD-459)
import { bindCapNotes } from "../cap-notes.js"; // a full text box says so (logic/limits.js)
import { bindTwoStep } from "../settings/two-step.js"; // Settings → Account → 2FA
import { bindTutorial } from "../tutorial.js"; // Markey's tutorial: brand-new accounts start here (NOD-457)
import { bindInfo } from "../info.js";
import { bindGlassSelect } from "../glass-select.js";
import { bindTips } from "../tips.js"; // starter tips: one per main tab, the first time you open it

export function bindScreens({ store, ui, render, toast, getCtx, profiles }) {
  bindLibrary({ ui, render }); // before bindEvents: its Esc must see an open movie before that closes
  bindEvents({ store, ui, render, toast, getCtx });
  bindRails();
  bindLaterKeys(document); // Tab never skips a Home row that is about to be built (ui/later-rows.js)
  bindBillboard(ui);
  bindHome({ store, ui, render, toast });
  bindRecentSearches({ ui, render });
  bindNights({ store, ui, render, toast, getCtx });
  bindSearchEvents({ ui, render, getCtx });
  bindChrome({ ui, toast });
  bindFriendsEvents({ ui, render });
  bindBell({ store, ui, render, getCtx, toast }); // the notification bell in the header (ui/bell.js)
  store.setTitles((id) => getCtx().byId.get(id)?.title); // movie names for friends' phone pop-ups (ui/settings/push.js)
  bindPerson({ store, ui, render, toast, getCtx });
  bindSeries({ store, ui, render, toast, getCtx }); // before app.js listens for hashchange: it reads which series the address names
  bindLists({ store, ui, render, toast }); // the same, for which list the address names (ui/lists.js)
  bindMarathon({ ui, render, toast, getCtx }); // the same, for the marathon planner
  bindLetterboxd({ store, ui, render, toast, getCtx }); // Import from Letterboxd: its own full screen (ui/letterboxd/letterboxd.js)
  bindHoverPreview({ store, ui, getCtx }); // point at a poster on a computer: it grows into a preview card
  bindStats({ ui, render });
  bindShareCard({ ui, render, toast, getCtx });
  bindReactions({ store, toast });
  bindDiary({ store, ui, render, toast, getCtx });
  bindPublicProfile({ store, ui, render, toast, getCtx });
  bindSignIn({ ui, render });
  bindCapNotes({ toast });
  bindTwoStep({ store, ui, render, toast });
  const syncTutorial = bindTutorial({ store, ui, render });
  const syncTips = bindTips({ ui });
  bindInfo();
  bindGlassSelect();
  bindMyProfile({ store, ui, render, toast, profiles }); // your display name and picture (ui/settings/my-profile.js)
  bindContact({ store, ui, render });
  bindFeedback({ store, ui, render }); // asks for feedback once someone has really used the site
  return { syncTutorial, syncTips };
}
