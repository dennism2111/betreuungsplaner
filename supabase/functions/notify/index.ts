// Wird von der Datenbank bei jedem neuen Verlaufseintrag (events) aufgerufen
// und verschickt die passende Push-Nachricht.
import { berlinNow, checkSecret, dayShort, db, loadProfiles, pushTo, range } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (!(await checkSecret(req))) return new Response("forbidden", { status: 403 });

  try {
    const { event_id } = await req.json();
    const { data: e, error } = await db.from("events").select("*").eq("id", event_id).single();
    if (error || !e) return new Response("event not found", { status: 404 });

    const profiles = await loadProfiles();
    const byId = Object.fromEntries(profiles.map((p) => [p.id, p]));
    const name = (id: string | null) => (id && byId[id]?.name) || "Jemand";
    const parents = profiles.filter((p) => p.role === "parent").map((p) => p.id);
    const grandparents = profiles.filter((p) => p.role === "grandparent").map((p) => p.id);
    const when = `${dayShort(e.slot_date)} · ${range(e.start_time, e.end_time)}`;
    const isFuture = e.slot_date >= berlinNow().date;

    let to: string[] = [];
    let title = "Betreuungsplaner";
    let body = "";
    let url = "./";

    switch (e.kind) {
      case "created":
        to = grandparents;
        title = "Neuer Slot";
        body = `${when} – ${e.category}`;
        url = "./#/offen";
        break;
      case "created_series":
        to = grandparents;
        title = `${e.count} neue Slots`;
        body = `ab ${dayShort(e.slot_date)}, wöchentlich ${range(e.start_time, e.end_time)} – ${e.category}`;
        url = "./#/offen";
        break;
      case "taken":
        to = parents;
        title = `${name(e.actor)} übernimmt`;
        body = `${when} – ${e.category}`;
        url = "./#/neuigkeiten";
        break;
      case "released":
        to = [...parents, ...grandparents];
        title = `${name(e.affected)} hat abgesagt`;
        body = `${when} – ${e.category} ist wieder offen`;
        url = "./#/neuigkeiten";
        break;
      case "updated":
        if (!isFuture) break;
        to = e.affected ? [e.affected] : grandparents;
        title = "Slot geändert";
        body = `${when} – ${e.category}`;
        url = e.affected ? "./#/termine" : "./#/offen";
        break;
      case "deleted":
        if (!isFuture) break;
        to = e.affected ? [e.affected] : grandparents;
        title = "Slot entfällt";
        body = `${when} – ${e.category}`;
        url = e.affected ? "./#/termine" : "./#/offen";
        break;
      case "open_tomorrow":
        to = [...parents, ...grandparents];
        title = "Morgen noch offen";
        body = `${range(e.start_time, e.end_time)} – ${e.category}`;
        url = "./";
        break;
    }

    // Wer die Änderung selbst gemacht hat, bekommt keine Nachricht. Abgeschaltete Benachrichtigungen respektieren.
    to = to.filter((id) => id !== e.actor && byId[id]?.notify);
    const sent = await pushTo(to, { title, body, url, tag: e.slot_id ? `slot-${e.slot_id}` : undefined });
    return Response.json({ kind: e.kind, recipients: to.length, sent });
  } catch (err) {
    console.error(err);
    return new Response("error", { status: 500 });
  }
});
