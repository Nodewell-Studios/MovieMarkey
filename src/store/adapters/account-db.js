// Your account's extras in the database: Certified Original, the public profile link, phone
// pop-ups, feedback and Contact us, your name and picture, and "Copy my data".
import { fail } from "./db-rows.js";
import { exportExtras } from "./export-extras.js";

export function accountMethods({ supabase }) {
  return {
    // ---- Certified Original (migration 0017) ----
    // Your place among the first 100 people to join (1..100), or null. Only your own place.
    async originalNumber() {
      const { data, error } = await supabase.rpc("my_original_number");
      fail(error);
      return Number.isInteger(data) ? data : null;
    },

    // ---- public profile link (migration 0014, NOD-443) ----
    // Your own row only (the database shows nobody else theirs). null = the link is off.
    async readPublic(id) {
      const { data, error } = await supabase.from("public_profiles").select("handle, favs, genres, badges, accent, watched").eq("owner_id", id).maybeSingle();
      fail(error);
      return data ?? null;
    },
    // Turn it on, or update the copy strangers see. A handle someone else has is "taken".
    async savePublic(id, row) {
      const { error } = await supabase.from("public_profiles")
        .upsert({ owner_id: id, handle: row.handle, favs: row.favs, genres: row.genres, badges: row.badges, accent: row.accent, watched: row.watched }, { onConflict: "owner_id" });
      if (error?.code === "23505") throw { code: "taken" };
      fail(error);
    },
    // Turn it off: the row is deleted, so the link stops working at once.
    async deletePublic(id) {
      fail((await supabase.from("public_profiles").delete().eq("owner_id", id)).error);
    },

    // ---- phone pop-ups (migration 0019, supabase/functions/push) ----
    // The server's public key, so this device can sign up with its push service.
    // null = pop-ups aren't set up on the server (no function or no key yet).
    async pushKey() {
      try {
        const { data, error } = await supabase.functions.invoke("push", { body: { key: true } });
        return !error && typeof data?.key === "string" ? data.key : null;
      } catch { return null; }
    },
    async savePushDevice(id, { endpoint, p256dh, auth }) {
      fail((await supabase.from("push_subs").upsert({ endpoint, person_id: id, p256dh, auth }, { onConflict: "endpoint", ignoreDuplicates: true })).error);
    },
    async forgetPushDevice(id, endpoint) {
      fail((await supabase.from("push_subs").delete().eq("person_id", id).eq("endpoint", endpoint)).error);
    },

    // ---- feedback (migration 0016) ----
    // Goes to the MovieMarkey team. The database allows 5 a day; past that it says
    // "feedback_limit", which comes back as { code: "limit" }.
    async sendFeedback(id, { stars, text }) {
      const { error } = await supabase.from("feedback").insert({ person_id: id, stars, text, app_version: "web" });
      if (error && /feedback_limit/.test(error.message || "")) throw { code: "limit" };
      fail(error);
    },

    // Contact us (migration 0021): same table, kind says what it is, no stars.
    async sendContact(id, { kind, text }) {
      const { error } = await supabase.from("feedback").insert({ person_id: id, kind, text, app_version: "web" });
      if (error && /feedback_limit/.test(error.message || "")) throw { code: "limit" };
      fail(error);
    },

    // Your name and picture, the only columns of profiles you may change besides who
    // can see you (migration 0001 grants exactly those).
    async saveProfile(id, { name, avatarUrl }) {
      const { error } = await supabase.from("profiles").update({ display_name: name, avatar_url: avatarUrl || null }).eq("id", id);
      fail(error);
    },
    async signInPhoto() {
      const { data } = await supabase.auth.getUser();
      const meta = data?.user?.user_metadata || {};
      const url = meta.avatar_url || meta.picture || "";
      return typeof url === "string" && url.startsWith("https://") ? url : "";
    },

    exportExtras: (id) => exportExtras(supabase, id),
  };
}
