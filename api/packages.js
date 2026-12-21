// Hour packages (purchases).
//   POST   /api/packages       -> { client_id, hours, amount_paid?, currency?, purchased_at, months? | expires_at?, note?,
//                                   proof_base64?, proof_name?, proof_type? }   (payment screenshot / PDF, max 3 MB)
//                                 expiry defaults to purchase date + 1 month
//   PATCH  /api/packages?id=N  -> any of hours, amount_paid, currency, purchased_at, expires_at, note (owner, 2026-12-02: edit a purchase)
//   DELETE /api/packages?id=N
//   Floosy (owner, 2026-12-21): POST answers floosy: { id, status, applied } (body floosy: true/false = already answered);
//   PATCH/DELETE answer floosy: { id, status } when a change to Floosy now waits for approval, else null
import { db } from "./_lib/db.js";
import { withErrors, json, requireAuth } from "./_lib/util.js";
import { suggestFloosyAdd, suggestFloosyUpdate, suggestFloosyRemove } from "./_lib/suggestions.js";

/* 💰 G7 (2026-12-21): what a client paid can go into Floosy as income ("pkg<id>") — only once the admin approves it
   (owner: "ask me like a pop up and I approve or decline"). An edit or a delete becomes a suggestion the same way. */

const MAX_PROOF_BYTES = 3 * 1024 * 1024;
const MAGIC = [
  { type: "image/png", check: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: "image/jpeg", check: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/webp", check: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  { type: "application/pdf", check: (b) => b.subarray(0, 5).toString() === "%PDF-" },
];

/** Returns { hex, name, type } or an error string. */
function parseProof(b) {
  const buf = Buffer.from(String(b.proof_base64), "base64");
  if (!buf.length) return "Could not read the attached file";
  if (buf.length > MAX_PROOF_BYTES) return "Attachment is too large (max 3 MB)";
  const kind = MAGIC.find((m) => m.check(buf));
  if (!kind) return "Attachment must be a PNG, JPEG, WebP image or a PDF";
  return { hex: "\\x" + buf.toString("hex"), name: String(b.proof_name || "payment-proof").slice(0, 200), type: kind.type };
}

/** a purchase that came from a real online payment (not a test one) */
async function paidOnline(sql, id) {
  const [p] = await sql`SELECT 1 FROM portal_payments WHERE package_id = ${id} AND status = 'completed' AND NOT is_test`;
  return !!p;
}
const iso = (d) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);

export default withErrors(async (req, res) => {
  if (!requireAuth(req, res)) return;
  const sql = await db();

  if (req.method === "POST") {
    const b = req.body || {};
    const clientId = Number(b.client_id);
    const hours = Number(b.hours);
    if (!clientId) return json(res, 400, { error: "client_id is required" });
    if (!hours || hours <= 0) return json(res, 400, { error: "hours must be a positive number" });
    const purchased = String(b.purchased_at || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(purchased)) return json(res, 400, { error: "purchased_at must be YYYY-MM-DD" });
    const months = Math.max(1, Math.min(24, Number(b.months) || 1));
    const explicitExpiry = /^\d{4}-\d{2}-\d{2}$/.test(String(b.expires_at || "")) ? b.expires_at : null;

    let proof = null;
    if (b.proof_base64) {
      proof = parseProof(b);
      if (typeof proof === "string") return json(res, 400, { error: proof });
    }

    if (b.amount_paid != null && b.amount_paid !== "" && !(Number(b.amount_paid) >= 0)) return json(res, 400, { error: "The amount paid can't be negative." });
    const [pkg] = await sql`INSERT INTO hour_packages
        (client_id, hours, amount_paid, currency, purchased_at, expires_at, note, proof, proof_name, proof_type)
      VALUES (${clientId}, ${hours}, ${b.amount_paid ? Number(b.amount_paid) : null}, ${b.currency ? String(b.currency).slice(0, 8) : null},
              ${purchased}::date,
              COALESCE(${explicitExpiry}::date, (${purchased}::date + make_interval(months => ${months}))::date),
              ${b.note ? String(b.note).slice(0, 500) : null},
              ${proof ? proof.hex : null}::bytea, ${proof ? proof.name : null}, ${proof ? proof.type : null})
      RETURNING id, client_id, hours, amount_paid, currency, purchased_at, expires_at, note, (proof IS NOT NULL) AS has_proof`;
    // floosy: true (the admin said yes in the form's own popup) adds it now, false records the no, absent leaves it waiting
    const floosy = await suggestFloosyAdd(sql, pkg, "admin", typeof b.floosy === "boolean" ? b.floosy : undefined);
    return json(res, 201, { package: pkg, floosy });
  }

  if (req.method === "PATCH") {
    const id = Number(req.query.id);
    if (!id) return json(res, 400, { error: "id is required" });
    const b = req.body || {};
    const [old] = await sql`SELECT * FROM hour_packages WHERE id = ${id}`;
    if (!old) return json(res, 404, { error: "Purchase not found" });
    const isD = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
    const hours = b.hours != null ? Number(b.hours) : Number(old.hours);
    if (!(hours > 0)) return json(res, 400, { error: "hours must be a positive number" });
    const bought = b.purchased_at != null ? String(b.purchased_at).slice(0, 10) : null;
    const expires = b.expires_at != null ? String(b.expires_at).slice(0, 10) : null;
    if (bought != null && !isD(bought)) return json(res, 400, { error: "Pick the date it was bought." });
    if (expires != null && !isD(expires)) return json(res, 400, { error: "Pick the date it expires." });
    const amount = "amount_paid" in b ? (b.amount_paid === "" || b.amount_paid == null ? null : Number(b.amount_paid)) : old.amount_paid;
    if (amount != null && !(amount >= 0)) return json(res, 400, { error: "The amount paid can't be negative." });
    const currency = "currency" in b ? (String(b.currency || "").trim().slice(0, 8) || null) : old.currency;
    // bought online (owner, 2026-12-21): its invoice says paid, so what was bought and paid can't change here; the expiry and note still can
    const online = await paidOnline(sql, id);
    if (online && (hours !== Number(old.hours) || Number(amount) !== Number(old.amount_paid) || currency !== old.currency || (bought && bought !== iso(old.purchased_at))))
      return json(res, 409, { error: "This purchase was paid online and has an invoice: only its expiry date and note can change." });
    const note = "note" in b ? (String(b.note || "").trim().slice(0, 500) || null) : old.note;
    const [pkg] = await sql`UPDATE hour_packages SET hours = ${hours}, amount_paid = ${amount}, currency = ${currency}, note = ${note},
        purchased_at = COALESCE(${bought}::date, purchased_at), expires_at = COALESCE(${expires}::date, expires_at)
      WHERE id = ${id}
      RETURNING id, client_id, hours, amount_paid, currency, purchased_at, expires_at, note, (proof IS NOT NULL) AS has_proof`;
    if (pkg.expires_at < pkg.purchased_at) {
      await sql`UPDATE hour_packages SET expires_at = ${old.expires_at}, purchased_at = ${old.purchased_at} WHERE id = ${id}`;
      return json(res, 400, { error: "It can't expire before the day it was bought." });
    }
    if (Number(pkg.amount_paid) !== Number(old.amount_paid) || (pkg.currency || null) !== (old.currency || null) || iso(pkg.purchased_at) !== iso(old.purchased_at))
      return json(res, 200, { package: pkg, floosy: await suggestFloosyUpdate(sql, pkg) });
    return json(res, 200, { package: pkg, floosy: null });
  }

  if (req.method === "DELETE") {
    const id = Number(req.query.id);
    if (!id) return json(res, 400, { error: "id is required" });
    if (await paidOnline(sql, id)) return json(res, 409, { error: "This purchase was paid online and has an invoice, so it can't be deleted." });
    const [gone] = await sql`DELETE FROM hour_packages WHERE id = ${id} RETURNING id, client_id, hours`;
    return json(res, 200, { ok: true, floosy: gone ? await suggestFloosyRemove(sql, gone) : null });
  }

  return json(res, 405, { error: "Method not allowed" });
});
