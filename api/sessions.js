// Session records (with optional meeting-minutes PDF, stored in Postgres).
//   POST   /api/sessions       -> { client_id, session_date, hours, topic?, meeting_id?, file_upload_id?, file_name? }
//   PATCH  /api/sessions?id=N  -> { session_date?, hours?, topic?, file_upload_id?, file_name?, remove_file? } (a new file replaces the old one)
//   DELETE /api/sessions?id=N
//
// Scheduled meetings and the admin's settings live here too — the Hobby plan's
// twelve functions are all taken, so they are a resource of this one:
//   GET    /api/sessions?resource=meetings               -> everything still to come, all clients
//   GET    /api/sessions?resource=meetings&client_id=N   -> one client's meetings, newest first
//   POST   /api/sessions?resource=meetings               -> { client_id, local: "YYYY-MM-DDTHH:MM", timezone, duration_min, link?, topic? }
//                                                           + repeat: { days: [0-6], interval: 1|2, until: "credit"|"count"|"date", count?, until_date? }
//                                                           + preview: true to see what a repeat rule would make without making it
//   PATCH  /api/sessions?resource=meetings&id=N          -> the same fields; a new time re-arms the reminders
//   PATCH  /api/sessions?resource=meetings&client_id=N&scope=upcoming -> { link } on every meeting of theirs still to come
//   DELETE /api/sessions?resource=meetings&id=N          -> &scope=following takes the rest of its series with it
//   GET    /api/sessions?resource=settings               -> { timezone, default_link, notify_email, ... }
//   PUT    /api/sessions?resource=settings               -> any of those
import { db } from "./_lib/db.js";
import { withErrors, json, requireAuth } from "./_lib/util.js";
import { handleMeetings, handleSettings } from "./_lib/meetings.js";
import { adminPortal } from "./_lib/portal.js";
import { handleEstate } from "./_lib/estate.js";
import { handleUpload, checkUpload, attachUpload, dropUpload } from "./_lib/files.js";
import { suggestGoalHours, dropPending } from "./_lib/suggestions.js";


/** The file sent with a save: pieces already uploaded (file_upload_id). Returns null, { upload }, or an error string. */
async function readFile(sql, b) {
  if (b.file_upload_id) {
    const file = await checkUpload(sql, b.file_upload_id, b.file_name || b.pdf_name);
    // a refused file's pieces go at once, not after a day
    if (typeof file === "string") { await dropUpload(sql, b.file_upload_id); return file; }
    return { upload: b.file_upload_id, file };
  }
  return null;
}

async function saveFile(sql, sessionId, f) {
  return attachUpload(sql, sessionId, f.upload, f.file);
}

async function one(sql, id) {
  const [s] = await sql`SELECT id, client_id, session_date, hours, topic, pdf_name, file_type,
      coalesce(file_size, octet_length(pdf)) AS file_size, (pdf IS NOT NULL) AS has_pdf
    FROM client_sessions WHERE id = ${id}`;
  return s;
}

export default withErrors(async (req, res) => {
  if (!requireAuth(req, res)) return;
  const sql = await db();

  if (req.query.resource === "meetings") return handleMeetings(req, res, sql);
  if (req.query.resource === "settings") return handleSettings(req, res, sql);
  if (req.query.resource === "portal") return adminPortal(req, res, sql);
  // 🕊 trusted people, missed lessons, the debts statement (see _lib/estate.js)
  if (req.query.resource === "estate") return handleEstate(req, res, sql);
  if (req.query.resource === "upload") return handleUpload(req, res, sql);

  if (req.method === "POST") {
    const b = req.body || {};
    const clientId = Number(b.client_id);
    const hours = Number(b.hours);
    if (!clientId) return json(res, 400, { error: "client_id is required" });
    if (!hours || hours <= 0) return json(res, 400, { error: "hours must be a positive number" });
    const date = String(b.session_date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(res, 400, { error: "session_date must be YYYY-MM-DD" });

    const [cl] = await sql`SELECT id FROM clients WHERE id = ${clientId}`;
    if (!cl) return json(res, 404, { error: "Client not found" });
    // the scheduled meeting this record is for, when it came from one (it then stops asking "did it happen?")
    const [mt] = b.meeting_id ? await sql`SELECT id FROM meetings WHERE id = ${Number(b.meeting_id) || 0} AND client_id = ${clientId}` : [];
    // one record per lesson (audit 2026-12-21, #1): a lesson already recorded (by "Record as session", the missed-lesson
    // answer, or a late cancel) is not recorded again — the answer names the record that is there
    const already = async () => (mt ? (await sql`SELECT id FROM client_sessions WHERE meeting_id = ${mt.id} ORDER BY id LIMIT 1`)[0] : null);
    const had = await already();
    if (had) return json(res, 409, { recorded: true, session_id: had.id, error: "This lesson is already recorded." });
    const file = await readFile(sql, b);
    if (typeof file === "string") return json(res, 400, { error: file });

    let made;
    try {
      [made] = await sql`INSERT INTO client_sessions (client_id, session_date, hours, topic, meeting_id)
        SELECT ${clientId}, ${date}::date, ${hours}, ${b.topic ? String(b.topic).slice(0, 1000) : null}, ${mt ? mt.id : null}
        WHERE ${mt ? mt.id : null}::int IS NULL OR NOT EXISTS (SELECT 1 FROM client_sessions WHERE meeting_id = ${mt ? mt.id : null}::int)
        RETURNING id`;
    } catch (e) {
      // two taps at once: the one-per-meeting index (db.js) refuses the second
      if (!/unique|duplicate/i.test(String(e.message))) throw e;
    }
    if (!made) {
      if (file) await dropUpload(sql, file.upload);
      const won = await already();
      return json(res, 409, { recorded: true, session_id: won ? won.id : null, error: "This lesson is already recorded." });
    }
    if (mt) await sql`UPDATE missed_meetings SET who = 'held', answered_at = coalesce(answered_at, now()) WHERE meeting_id = ${mt.id} AND who IS NULL`.catch(() => {});
    if (file) await saveFile(sql, made.id, file);
    // may it count toward the hours goal? asked in a popup, never set by itself (owner, 2026-12-21)
    const goal = await suggestGoalHours(sql, made.id);
    return json(res, 201, { session: await one(sql, made.id), goal });
  }

  if (req.method === "PATCH") {
    const id = Number(req.query.id);
    if (!id) return json(res, 400, { error: "id is required" });
    const b = req.body || {};
    const hours = Number(b.hours);
    if (!hours || hours <= 0) return json(res, 400, { error: "hours must be a positive number" });
    const date = String(b.session_date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(res, 400, { error: "session_date must be YYYY-MM-DD" });
    // check the new file first, so a bad one leaves the session as it was
    const file = await readFile(sql, b);
    if (typeof file === "string") return json(res, 400, { error: file });

    const [found] = await sql`UPDATE client_sessions
      SET session_date = ${date}::date, hours = ${hours}, topic = ${b.topic ? String(b.topic).slice(0, 1000) : null}
      WHERE id = ${id} RETURNING id`;
    if (!found) return json(res, 404, { error: "Session not found" });
    // a goal question still waiting says the new day and hours
    const [asking] = await sql`SELECT 1 FROM suggestions WHERE kind = 'goal_hours' AND ref = ${"ses" + id} AND status = 'pending'`;
    if (asking) await suggestGoalHours(sql, id);
    if (file) await saveFile(sql, id, file);
    // remove_file: true takes the file off
    else if (b.remove_file) await sql`UPDATE client_sessions SET pdf = NULL, pdf_name = NULL, file_type = NULL, file_size = NULL WHERE id = ${id}`;
    return json(res, 200, { session: await one(sql, id) });
  }

  if (req.method === "DELETE") {
    const id = Number(req.query.id);
    if (!id) return json(res, 400, { error: "id is required" });
    await sql`DELETE FROM client_sessions WHERE id = ${id}`;
    await dropPending(sql, "ses" + id, ["goal_hours"]);
    return json(res, 200, { ok: true });
  }

  return json(res, 405, { error: "Method not allowed" });
});
