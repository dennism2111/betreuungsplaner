// Gemeinsame Hilfen für die Edge Functions "notify" und "remind".
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
// Ältere Projekte: SUPABASE_SERVICE_ROLE_KEY. Neuere Projekte können zusätzlich SUPABASE_SECRET_KEY haben.
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY")!;

export const db = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

export type Profile = {
  id: string;
  name: string;
  role: "parent" | "grandparent";
  notify: boolean;
  remind_evening: boolean;
};

export type PushPayload = { title: string; body: string; url: string; tag?: string };

let cachedSecret: string | null = null;

/** Prüft den Header x-secret gegen das Geheimnis in der Datenbank. */
export async function checkSecret(req: Request): Promise<boolean> {
  const got = req.headers.get("x-secret");
  if (!got) return false;
  if (!cachedSecret) {
    const { data, error } = await db.rpc("internal_secret");
    if (error || !data) {
      console.error("internal_secret", error);
      return false;
    }
    cachedSecret = data as string;
  }
  return got === cachedSecret;
}

export async function loadProfiles(): Promise<Profile[]> {
  const { data, error } = await db.from("profiles").select("id,name,role,notify,remind_evening");
  if (error) throw error;
  return (data ?? []) as Profile[];
}

/** Schickt eine Push-Nachricht an alle Geräte der genannten Nutzer. */
export async function pushTo(userIds: string[], payload: PushPayload): Promise<number> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return 0;
  const { data: subs, error } = await db
    .from("push_subscriptions")
    .select("endpoint,p256dh,auth")
    .in("user_id", ids);
  if (error) throw error;
  let sent = 0;
  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60 * 24, urgency: "high" },
        );
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // Gerät hat das Abo beendet: aufräumen
          await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        } else {
          console.error("push failed", status, e);
        }
      }
    }),
  );
  return sent;
}

// ---------- Formatierung (deutsch) ----------
const WD_SHORT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

export function hm(t: string | null): string {
  return (t ?? "").slice(0, 5);
}

export function dayShort(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WD_SHORT[wd]}, ${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.`;
}

export function range(a: string | null, b: string | null): string {
  return `${hm(a)}–${hm(b)}`;
}

/** Heutiges Datum und Stunde in Berlin. */
export function berlinNow(): { date: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Berlin",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}
