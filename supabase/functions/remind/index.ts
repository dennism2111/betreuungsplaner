// Wird von pg_cron um 17:00 und 18:00 UTC aufgerufen und arbeitet nur, wenn es in Berlin 19 Uhr ist.
// - Übernommene Slots von morgen: Erinnerung an die Person, die übernimmt.
// - Offene Slots von morgen: Verlaufseintrag "open_tomorrow" (-> Push an alle über "notify").
// Zum Testen: POST mit {"force": true}.
import { addDays, berlinNow, checkSecret, db, loadProfiles, pushTo, range } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (!(await checkSecret(req))) return new Response("forbidden", { status: 403 });

  let force = false;
  try {
    force = Boolean((await req.json())?.force);
  } catch {
    // leerer Body
  }

  const now = berlinNow();
  if (!force && now.hour !== 19) return Response.json({ skipped: true, hour: now.hour });

  try {
    const tomorrow = addDays(now.date, 1);
    const { data: slots, error } = await db
      .from("slots")
      .select("*")
      .eq("slot_date", tomorrow)
      .order("start_time");
    if (error) throw error;

    const profiles = await loadProfiles();
    const byId = Object.fromEntries(profiles.map((p) => [p.id, p]));
    let reminders = 0;
    let open = 0;

    for (const s of slots ?? []) {
      if (s.taken_by) {
        const p = byId[s.taken_by];
        if (p?.notify && p?.remind_evening) {
          reminders += await pushTo([p.id], {
            title: "Erinnerung für morgen",
            body: `${range(s.start_time, s.end_time)} – ${s.category}${s.note ? ` · ${s.note}` : ""}`,
            url: "./#/termine",
            tag: `remind-${s.id}`,
          });
        }
      } else {
        open++;
        await db.from("events").insert({
          kind: "open_tomorrow",
          slot_id: s.id,
          slot_date: s.slot_date,
          start_time: s.start_time,
          end_time: s.end_time,
          category: s.category,
        });
      }
    }
    return Response.json({ tomorrow, reminders, open });
  } catch (err) {
    console.error(err);
    return new Response("error", { status: 500 });
  }
});
