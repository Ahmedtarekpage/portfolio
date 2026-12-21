// Notifications that reach a phone or computer with the page closed (Web Push), owner 2026-12-02.
// The browser hands over a subscription (an endpoint + keys); we keep it, and send to it with the
// VAPID keys (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY in Vercel). client_id NULL = the admin.
// A subscription the push service says is gone (404/410) is forgotten.
import webpush from "web-push";

let ready = null;
function setup() {
  if (ready !== null) return ready;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (ready = false);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://ahmedtarek.tech", pub, priv);
  return (ready = true);
}
export const pushKey = () => process.env.VAPID_PUBLIC_KEY || "";

/* Only the browsers' own push services (audit 2026-12-21, #52): the server sends to whatever address it keeps, so an
   address anywhere else would make this site call it. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export function pushHostOk(endpoint) {
  try {
    const u = new URL(String(endpoint));
    return u.protocol === "https:" && !u.port && !u.username && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch { return false; }
}

/** keeps a subscription for a client (clientId) or the admin (null). Returns true, false (not a usable subscription),
 *  or "taken" when that browser is already someone else's — it is never moved to another person. */
export async function savePush(sql, sub, clientId) {
  if (!sub || typeof sub.endpoint !== "string" || sub.endpoint.length > 1000 || !pushHostOk(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return false;
  const keys = JSON.stringify({ p256dh: String(sub.keys.p256dh).slice(0, 200), auth: String(sub.keys.auth).slice(0, 100) });
  const [row] = await sql`INSERT INTO push_subs (endpoint, client_id, keys) VALUES (${sub.endpoint}, ${clientId}, ${keys}::jsonb)
    ON CONFLICT (endpoint) DO UPDATE SET keys = EXCLUDED.keys
      WHERE push_subs.client_id IS NOT DISTINCT FROM EXCLUDED.client_id
    RETURNING endpoint`;
  return row ? true : "taken";
}

/** sends { title, body, url, tag } to everyone subscribed on one side */
export async function push(sql, clientId, payload) {
  if (!setup()) return 0;
  const subs = clientId == null ? await sql`SELECT * FROM push_subs WHERE client_id IS NULL`
    : await sql`SELECT * FROM push_subs WHERE client_id = ${clientId}`;
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), { TTL: 60 * 60 * 24 });
      sent++;
    } catch (e) {
      if (e && (e.statusCode === 404 || e.statusCode === 410)) await sql`DELETE FROM push_subs WHERE endpoint = ${s.endpoint}`;
      else console.error("push", e && e.statusCode, e && e.body);
    }
  }));
  return sent;
}
