// Neon Postgres client + lazy schema creation (runs once per lambda instance).
import { neon } from "@neondatabase/serverless";
import crypto from "node:crypto";
import { ensureRoutineTables } from "./routines.js";

let _sql = null;
let _ready = null;

function client() {
  if (!_sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL env var is not set — add a Neon Postgres database to the Vercel project");
    _sql = neon(url);
  }
  return _sql;
}

async function migrate(sql) {
  await sql`CREATE TABLE IF NOT EXISTS wa_credentials (
    id TEXT PRIMARY KEY,
    public_key TEXT NOT NULL,
    counter BIGINT NOT NULL DEFAULT 0,
    transports TEXT,
    label TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS clients (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    nationality TEXT,
    transaction_type TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS hour_packages (
    id SERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    hours NUMERIC NOT NULL,
    amount_paid NUMERIC,
    currency TEXT,
    purchased_at DATE NOT NULL,
    expires_at DATE NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS gender TEXT`;
  // read-only share links for clients
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS share_token TEXT`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS clients_share_token_idx ON clients (share_token)`;
  // optional client photo, shown in place of the gender avatar — a small
  // square data: URL (the browser crops/compresses before upload)
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS photo TEXT`;
  // the zone a client was last scheduled in, offered first the next time
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS timezone TEXT`;
  // owner, 2026-12-02: an exam plan — exam day, the days and hours they can study, the slot size
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS exam JSONB`;
  // ---- the client portal (owner, 2026-12-02): chat, booking requests, files, packages for sale, payments, activity
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS onboarded_at TIMESTAMPTZ`;
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ`;
  // archived (owner, 2026-12-21): out of the lists, link closed, money records kept
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ`;
  await sql`CREATE TABLE IF NOT EXISTS portal_messages (
    id SERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    sender TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text',
    body TEXT,
    file_store TEXT, file_ref TEXT, file_name TEXT, file_type TEXT, file_size INTEGER, file_expires TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at TIMESTAMPTZ
  )`;
  await sql`CREATE INDEX IF NOT EXISTS portal_messages_client_idx ON portal_messages (client_id, id)`;
  await sql`CREATE TABLE IF NOT EXISTS portal_files (
    id SERIAL PRIMARY KEY,
    data BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS portal_requests (
    id SERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    meeting_id INTEGER,
    duration_min INTEGER NOT NULL,
    tz TEXT NOT NULL,
    slots JSONB NOT NULL,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    counter JSONB,
    chosen TIMESTAMPTZ,
    answer TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ
  )`;
  await sql`CREATE TABLE IF NOT EXISTS portal_packs (
    id SERIAL PRIMARY KEY,
    title TEXT,
    hours NUMERIC NOT NULL,
    price NUMERIC NOT NULL,
    currency TEXT NOT NULL DEFAULT 'AED',
    months INTEGER NOT NULL DEFAULT 1,
    popular BOOLEAN NOT NULL DEFAULT false,
    active BOOLEAN NOT NULL DEFAULT true,
    position INTEGER NOT NULL DEFAULT 0
  )`;
  await sql`CREATE TABLE IF NOT EXISTS portal_payments (
    id SERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    pack_id INTEGER,
    intent_id TEXT UNIQUE,
    amount NUMERIC NOT NULL,
    currency TEXT NOT NULL,
    hours NUMERIC NOT NULL,
    months INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'created',
    package_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    paid_at TIMESTAMPTZ
  )`;
  // owner, 2026-12-21: a move asked inside the cancel window; an invoice frozen the day it was paid
  await sql`ALTER TABLE portal_requests ADD COLUMN IF NOT EXISTS late BOOLEAN NOT NULL DEFAULT false`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS seller JSONB`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS promo_code TEXT`;
  await sql`CREATE TABLE IF NOT EXISTS portal_events (
    id BIGSERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    meta JSONB,
    at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS portal_events_client_idx ON portal_events (client_id, at DESC)`;
  // promo codes (owner, 2026-12-02): % or a fixed amount off, on one package or all, with optional limits
  await sql`CREATE TABLE IF NOT EXISTS portal_promos (
    id SERIAL PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL DEFAULT 'percent',
    value NUMERIC NOT NULL,
    pack_id INTEGER,
    client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
    max_uses INTEGER,
    used INTEGER NOT NULL DEFAULT 0,
    expires_at DATE,
    active BOOLEAN NOT NULL DEFAULT true,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS promo_id INTEGER`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS list_price NUMERIC`;
  // VAT, the expiry policy they agreed to, invoices (owner, 2026-12-02)
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS discount NUMERIC`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS subtotal NUMERIC`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS vat NUMERIC`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS vat_rate NUMERIC`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS agreed_at TIMESTAMPTZ`;
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS expires_on DATE`;
  // a line under each package (owner, 2026-12-02) and the four packages from the pricing sheet, at 87.5% of it, added once
  await sql`ALTER TABLE portal_packs ADD COLUMN IF NOT EXISTS blurb TEXT`;
  // the currency a client sees prices in (they still pay in AED)
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS currency TEXT`;
  // a test purchase (Ziina test mode) by an account on TEST_BUYER_EMAILS
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false`;
  // or switched on per client from admin (owner, 2026-12-02)
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS test_buyer BOOLEAN NOT NULL DEFAULT false`;
  // a test purchase moved no money (owner, 2026-12-21): it never counts as paid
  await sql`UPDATE hour_packages SET amount_paid = 0 WHERE amount_paid <> 0 AND id IN (SELECT package_id FROM portal_payments WHERE is_test AND package_id IS NOT NULL)`;
  // the client page's password (owner, 2026-12-02): scrypt hash, a version that signs everyone out when it changes,
  // a temporary one the admin made (must be changed), the "forgot" flag, and a lock after too many wrong tries
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS pass_hash TEXT`;
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS pass_ver INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS pass_temp BOOLEAN NOT NULL DEFAULT false`;
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS pass_reset_asked_at TIMESTAMPTZ`;
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS pass_fails INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS pass_locked_until TIMESTAMPTZ`;
  // a client can ask for a repeating lesson: { interval: 1|2, until: credit|count|date, count, until_date }
  await sql`ALTER TABLE portal_requests ADD COLUMN IF NOT EXISTS repeat JSONB`;
  await sql`ALTER TABLE portal_requests ADD COLUMN IF NOT EXISTS series_id TEXT`;
  // moving a lesson of a series: just this one, or this one and every one after it
  await sql`ALTER TABLE portal_requests ADD COLUMN IF NOT EXISTS scope TEXT`;
  await sql`CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
  const [seeded] = await sql`SELECT 1 FROM app_settings WHERE key = 'packs_seed_v1'`;
  if (!seeded) {
    const seed = [
      ["Kickoff Trial", 6, 525, "Test the waters, initial scoping, basic feature setup.", false, 1],
      ["Project Sprint", 20, 1662.5, "Defined milestones, light part-time support.", false, 2],
      ["Momentum Builder", 30, 2362.5, "Solid commitment, regular weekly progress.", true, 3],
      ["Scale Accelerator", 60, 4462.5, "High-impact output, maximum value retainer.", false, 4],
    ];
    for (const [title, hours, price, blurb, popular, pos] of seed) {
      await sql`INSERT INTO portal_packs (title, hours, price, currency, months, popular, active, position, blurb)
        VALUES (${title}, ${hours}, ${price}, 'AED', 1, ${popular}, true, ${pos}, ${blurb})`;
    }
    await sql`INSERT INTO app_settings (key, value) VALUES ('packs_seed_v1', ${new Date().toISOString()}) ON CONFLICT (key) DO NOTHING`;
  }
  // owner, 2026-12-21: tutoring words instead of consulting ones, and more time to use a bigger package.
  // Only packages still carrying the first wording change; prices stay; hours already bought keep their dates.
  const [worded] = await sql`SELECT 1 FROM app_settings WHERE key = 'packs_words_v2'`;
  if (!worded) {
    const words = [
      ["Test the waters, initial scoping, basic feature setup.", "Starter", 1, "Try a few lessons and see how we work together."],
      ["Defined milestones, light part-time support.", "Steady progress", 3, "About 2 lessons a week for a couple of months."],
      ["Solid commitment, regular weekly progress.", "Serious learner", 4, "Regular weekly lessons — the best fit for most students."],
      ["High-impact output, maximum value retainer.", "Full term", 6, "A whole term of lessons, for real progress or exam prep."],
    ];
    for (const [old, title, months, blurb] of words) await sql`UPDATE portal_packs SET title = ${title}, months = ${months}, blurb = ${blurb} WHERE blurb = ${old}`;
    await sql`INSERT INTO app_settings (key, value) VALUES ('packs_words_v2', ${new Date().toISOString()}) ON CONFLICT (key) DO NOTHING`;
  }
  // phone and browser notifications that arrive with the page closed (Web Push); client_id NULL = the admin
  await sql`CREATE TABLE IF NOT EXISTS push_subs (
    endpoint TEXT PRIMARY KEY,
    client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
    keys JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // session minutes and lecture files go 40 days after the lesson; the name stays so the page can say so
  await sql`ALTER TABLE client_sessions ADD COLUMN IF NOT EXISTS pdf_deleted_at TIMESTAMPTZ`;
  // Scheduled meetings — what is coming, as opposed to client_sessions, which
  // records what happened. starts_at is the instant; timezone is the zone it
  // was arranged in (the client's), which their reminder emails are written in.
  // The two remind_* columns are stamped when that reminder is claimed, so two
  // overlapping runs of the reminder job cannot both send it.
  await sql`CREATE TABLE IF NOT EXISTS meetings (
    id SERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL,
    duration_min INTEGER NOT NULL DEFAULT 60,
    timezone TEXT NOT NULL,
    link TEXT,
    topic TEXT,
    remind_day_at TIMESTAMPTZ,
    remind_2h_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // meetings made together as one repeating series share this, so "this one
  // and the ones after it" can be deleted in one go
  await sql`ALTER TABLE meetings ADD COLUMN IF NOT EXISTS series_id TEXT`;
  // the lecture a meeting covers (owner, 2026-12-01): its file sits in meeting_files, so listing
  // meetings never drags the bytes along; the name/type/size live on the meeting
  await sql`ALTER TABLE meetings ADD COLUMN IF NOT EXISTS lecture_name TEXT`;
  await sql`ALTER TABLE meetings ADD COLUMN IF NOT EXISTS lecture_type TEXT`;
  await sql`ALTER TABLE meetings ADD COLUMN IF NOT EXISTS lecture_size INTEGER`;
  await sql`CREATE TABLE IF NOT EXISTS meeting_files (
    meeting_id INTEGER PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
    data BYTEA NOT NULL
  )`;
  await sql`CREATE INDEX IF NOT EXISTS meetings_client_idx ON meetings (client_id)`;
  await sql`CREATE INDEX IF NOT EXISTS meetings_starts_idx ON meetings (starts_at)`;
  // the admin's own preferences: time zone, default meeting link, reminder address
  await sql`CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`;
  // payment-proof attachment (screenshot or PDF) on purchases
  await sql`ALTER TABLE hour_packages ADD COLUMN IF NOT EXISTS proof BYTEA`;
  await sql`ALTER TABLE hour_packages ADD COLUMN IF NOT EXISTS proof_name TEXT`;
  await sql`ALTER TABLE hour_packages ADD COLUMN IF NOT EXISTS proof_type TEXT`;
  await sql`CREATE TABLE IF NOT EXISTS client_sessions (
    id SERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    session_date DATE NOT NULL,
    hours NUMERIC NOT NULL DEFAULT 1,
    topic TEXT,
    pdf_name TEXT,
    pdf BYTEA,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // a session's file may be slides or a document, not just a PDF
  await sql`ALTER TABLE client_sessions ADD COLUMN IF NOT EXISTS file_type TEXT`;
  await sql`ALTER TABLE client_sessions ADD COLUMN IF NOT EXISTS file_size INTEGER`;
  // the scheduled meeting a session record is for (owner, 2026-12-21): so "did it happen?" matches by meeting, not by date
  await sql`ALTER TABLE client_sessions ADD COLUMN IF NOT EXISTS meeting_id INTEGER`;
  // big files arrive in pieces and are joined when the session is saved
  await sql`CREATE TABLE IF NOT EXISTS upload_chunks (
    upload_id TEXT NOT NULL,
    idx INTEGER NOT NULL,
    data BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (upload_id, idx)
  )`;
  // time tracking: quarterly category goals + daily to-do tasks
  await sql`CREATE TABLE IF NOT EXISTS quarters (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // anti-perfectionist mode: count 75% of the full weekly x weeks target as "done"
  await sql`ALTER TABLE quarters ADD COLUMN IF NOT EXISTS anti_perfectionist BOOLEAN NOT NULL DEFAULT false`;
  // owner, 2026-12-22: "make the first quarter start from 1st January". One time: the quarter that runs over
  // 1 Jan 2027 and was made before this day starts on 1 Jan (its end and everything in it stay as they are).
  await sql`UPDATE quarters SET start_date = '2027-01-01' WHERE start_date < '2027-01-01' AND end_date >= '2027-01-01' AND created_at < '2026-12-23'`;
  await sql`CREATE TABLE IF NOT EXISTS quarter_categories (
    id SERIAL PRIMARY KEY,
    quarter_id INTEGER NOT NULL REFERENCES quarters(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    weekly_hours NUMERIC NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // categories can now be goals-only (no hour target) — e.g. "Cashflow milestones"
  await sql`ALTER TABLE quarter_categories ALTER COLUMN weekly_hours DROP NOT NULL`;
  // categories are drag-orderable. Left nullable so the backfill below can tell
  // "never ordered" from "deliberately first" — a NOT NULL DEFAULT 0 would make
  // every row look unset on the next boot and re-backfill an order the user set.
  await sql`ALTER TABLE quarter_categories ADD COLUMN IF NOT EXISTS position INTEGER`;
  await sql`
    UPDATE quarter_categories c SET position = s.rn
    FROM (
      SELECT id, (ROW_NUMBER() OVER (PARTITION BY quarter_id ORDER BY created_at) - 1) AS rn
      FROM quarter_categories
    ) s
    WHERE c.id = s.id AND c.position IS NULL`;
  await sql`CREATE TABLE IF NOT EXISTS tasks (
    id SERIAL PRIMARY KEY,
    task_date DATE NOT NULL,
    title TEXT NOT NULL,
    category_id INTEGER REFERENCES quarter_categories(id) ON DELETE SET NULL,
    planned_hours NUMERIC,
    actual_hours NUMERIC,
    done BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_date_idx ON tasks (task_date)`;
  await sql`CREATE INDEX IF NOT EXISTS tasks_category_idx ON tasks (category_id)`;
  // drag-to-reorder position within a day, and a picked emoji icon per task
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS icon TEXT`;
  // written in afterwards by "fill empty days" rather than tracked on the day
  // itself, so the day can say so (owner, 2026-10-16)
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS estimated BOOLEAN NOT NULL DEFAULT false`;
  // stamped when a task is marked done -- powers the "completed by hour" chart
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ`;
  // half done: counts as 0.5 of a task in the day's % (owner, 2026-11-04);
  // never true together with done — PATCH clears one when the other is set
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS half BOOLEAN NOT NULL DEFAULT false`;
  // a time of day for a task, "HH:MM" from–to, plus a note beside it (owner, 2026-11-21:
  // prayers get their half hour and the real adhan/iqama time). auto_key marks the rows
  // the page fills by itself ("prayer:fajr", "azkar:morning"), so it can update them.
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS time_from TEXT`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS time_to TEXT`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS time_note TEXT`;
  await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS auto_key TEXT`;
  await ensureRoutineTables(sql);
  // One automatic task per key per day (owner-approved fix, 2026-12-21): two tabs opening the same day at
  // once both read "no prayer:fajr yet" and both added one. Once, guarded by its flag: the duplicates already
  // made are merged — of each (day, key) the most valuable row stays (done, then half, then one with actual
  // hours, a time moved by hand, a link or a note, else the oldest) and only the other copies of that exact
  // day+key go — then a unique index makes a second copy impossible ("prayer:fajr" and "prayer:fajr:hand"
  // are the same key). Inserts use ON CONFLICT DO NOTHING against this index.
  const [uniq] = await sql`SELECT 1 FROM app_settings WHERE key = 'auto_task_unique_v1'`;
  if (!uniq) {
    await sql`DELETE FROM tasks t USING (
        SELECT id, ROW_NUMBER() OVER (
          PARTITION BY task_date, regexp_replace(auto_key, ':hand$', '')
          ORDER BY done DESC, half DESC, (actual_hours IS NOT NULL) DESC, (auto_key LIKE '%:hand') DESC,
            (link IS NOT NULL) DESC, (time_note IS NOT NULL) DESC, id ASC) AS rn
        FROM tasks WHERE auto_key IS NOT NULL
      ) d
      WHERE t.id = d.id AND d.rn > 1`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS tasks_auto_uniq ON tasks (task_date, (regexp_replace(auto_key, ':hand$', ''))) WHERE auto_key IS NOT NULL`;
    await sql`INSERT INTO app_settings (key, value) VALUES ('auto_task_unique_v1', ${new Date().toISOString()}) ON CONFLICT (key) DO NOTHING`;
  }
  // the passkey's challenge, kept here between its two steps and deleted when used (one use, 5 minutes)
  await sql`CREATE TABLE IF NOT EXISTS wa_challenges (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    challenge TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
  )`;
  // failed passkey sign-ins, for the 10-in-10-minutes limit (kept a day)
  await sql`CREATE TABLE IF NOT EXISTS auth_fails (
    ip TEXT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS auth_fails_ip_idx ON auth_fails (ip, at)`;
  // the abandoned rebuild also re-pointed tasks.category_id at its new "categories"
  // table -- re-point it back at quarter_categories, nulling out any rows whose
  // id no longer resolves (those two tables use unrelated id sequences)
  await sql`DO $$ BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.constraint_column_usage
      WHERE constraint_name = 'tasks_category_id_fkey' AND table_name = 'categories'
    ) THEN
      ALTER TABLE tasks DROP CONSTRAINT tasks_category_id_fkey;
      UPDATE tasks SET category_id = NULL
        WHERE category_id IS NOT NULL AND category_id NOT IN (SELECT id FROM quarter_categories);
      ALTER TABLE tasks ADD CONSTRAINT tasks_category_id_fkey
        FOREIGN KEY (category_id) REFERENCES quarter_categories(id) ON DELETE SET NULL;
    END IF;
  END $$`;
  // an earlier, abandoned rebuild left behind a differently-shaped "goals" table
  // (cycle_key NOT NULL, category_id -> categories) -- drop it so it can be
  // recreated fresh with the shape this version of the app actually uses
  await sql`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'goals' AND column_name = 'cycle_key') THEN
      DROP TABLE goals;
    END IF;
  END $$`;
  // concrete numeric milestones within a category (e.g. "Job applications: 320/500"),
  // separate from the weekly-hour effort tracking above
  await sql`CREATE TABLE IF NOT EXISTS goals (
    id SERIAL PRIMARY KEY,
    category_id INTEGER NOT NULL REFERENCES quarter_categories(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    target NUMERIC NOT NULL,
    current NUMERIC NOT NULL DEFAULT 0,
    unit TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS goals_category_idx ON goals (category_id)`;
  // drag-to-reorder position, shared across all of a quarter's goals (not just
  // within one category) so the flat "all goals" view can be reordered too
  await sql`ALTER TABLE goals ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0`;
  // hidden from the flat "All goals" view only (by-category view always shows
  // everything) — stored server-side so it's the same on every device, not
  // just the browser that clicked "hide"
  await sql`ALTER TABLE goals ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false`;
  // which of the plan's four tracks a category belongs to (biz | brand | job |
  // learn), so the quarter can hand its goals due dates from the plan's
  // "in series" stretches (owner, 2026-10-21). Null: guessed from the name.
  await sql`ALTER TABLE quarter_categories ADD COLUMN IF NOT EXISTS track TEXT`;
  // which My week block categories (js/tools/week.js CAT keys: product, learn, job …) count as this
  // category's hours: its Logged hours and burn-up come from those blocks ticked ✓ (owner, 2026-12-21).
  // Null: guessed from the name in the page.
  await sql`ALTER TABLE quarter_categories ADD COLUMN IF NOT EXISTS week_cats TEXT[]`;
  // which plan phase's hours a day the quarter runs on (1-4); null follows the
  // plan's ticked milestones (owner, 2026-10-21: "choose from plan the phase")
  await sql`ALTER TABLE quarters ADD COLUMN IF NOT EXISTS plan_phase INTEGER`;
  // the quarter's own days off (0 = Sunday … 6 = Saturday); null follows the plan's weekend
  // (owner, 2026-11-21: "make sat sun friday free time by selecting for every quarter")
  await sql`ALTER TABLE quarters ADD COLUMN IF NOT EXISTS weekend INTEGER[]`;
  // A goal row only holds its value now; this holds what it was on each day,
  // so the Days graph can draw goals reached over time beside execution. One
  // row per goal per day — a day's last change wins.
  await sql`CREATE TABLE IF NOT EXISTS goal_log (
    goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    current NUMERIC NOT NULL,
    target NUMERIC NOT NULL,
    PRIMARY KEY (goal_id, day)
  )`;
  // rows the backfill spread across the past, as opposed to ones really recorded
  await sql`ALTER TABLE goal_log ADD COLUMN IF NOT EXISTS estimated BOOLEAN NOT NULL DEFAULT false`;
  // A goal with no history gets one reading: its value as of now. Nothing
  // earlier is invented — before this, how far along a goal was on a given
  // day was never recorded, so the line starts here rather than guessing.
  // Idempotent: only goals without any log row are touched.
  await sql`
    INSERT INTO goal_log (goal_id, day, current, target)
    SELECT g.id, CURRENT_DATE, g.current, g.target FROM goals g
    WHERE NOT EXISTS (SELECT 1 FROM goal_log l WHERE l.goal_id = g.id)
    ON CONFLICT DO NOTHING`;
  // one optional uploaded thumbnail per day, for the Days gallery tab —
  // stored as a data: URL (client resizes/compresses before upload)
  await sql`CREATE TABLE IF NOT EXISTS day_photos (
    task_date DATE PRIMARY KEY,
    photo_data TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // larger, higher-quality copy for the full-size lightbox — kept separate
  // from photo_data (the small thumbnail) so the bulk gallery fetch stays fast
  await sql`ALTER TABLE day_photos ADD COLUMN IF NOT EXISTS photo_full TEXT`;
  // Health tab (mood check-ins + CBT thought log) was removed — drop its
  // tables. IF EXISTS makes this a no-op after the first run post-deploy.
  await sql`DROP TABLE IF EXISTS moods`;
  await sql`DROP TABLE IF EXISTS thoughts`;
  // Ideas tab: a freeform, drag-to-reorder list of ideas (not tied to a day)
  // Site CMS: per-element overrides for the public pages, keyed by the stable
  // key cms.js derives from the DOM (template id where there is one, else a
  // hash of the original content). An absent row means "use what's in source".
  await sql`CREATE TABLE IF NOT EXISTS site_content (
    key TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'text',
    value TEXT NOT NULL,
    page TEXT,
    section TEXT,
    label TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // Uploaded images and short clips, served back from /api/media?id=N.
  await sql`CREATE TABLE IF NOT EXISTS site_media (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    data BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // Newsletter. A subscriber's token is what an unsubscribe link carries, so
  // nobody has to be logged in — or guessable — to get off the list. Removing
  // someone keeps the row and flips the status, so a re-subscribe cannot
  // silently resurrect an address that asked to be left alone.
  await sql`CREATE TABLE IF NOT EXISTS newsletter_subscribers (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT,
    source TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    token TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    unsubscribed_at TIMESTAMPTZ
  )`;
  // The address that signed someone up, kept only to rate-limit the public
  // form. Nothing reads it back out.
  await sql`ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS ip TEXT`;
  // What was sent, to how many, and when — so a send can never be a mystery.
  await sql`CREATE TABLE IF NOT EXISTS newsletter_campaigns (
    id SERIAL PRIMARY KEY,
    subject TEXT NOT NULL,
    html TEXT NOT NULL,
    recipients INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    errors TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS ideas (
    id SERIAL PRIMARY KEY,
    text TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // A meeting that was cancelled leaves a headstone behind for a while.
  // Google Calendar keeps an event it has already taken from a subscribed
  // feed when the event simply stops being in the file; it only removes it
  // when the feed says so (STATUS:CANCELLED). Owner, 2026-10-17: "I have
  // deleted abdullah today meeting but it still in my calendar".
  await sql`CREATE TABLE IF NOT EXISTS cancelled_meetings (
    meeting_id INTEGER PRIMARY KEY,
    client_name TEXT NOT NULL DEFAULT '',
    topic TEXT,
    starts_at TIMESTAMPTZ NOT NULL,
    duration_min INTEGER NOT NULL DEFAULT 60,
    cancelled_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;

  // Ten focus blocks a day, each with its posture, ticked by hand or by its own
  // 25-minute timer (owner, 2026-10-17: "daily target is 10 pomodoro … 1st
  // sitting, 2nd standing, 3rd walking treadmill"). The day is the Cairo day,
  // worked out by whoever writes the row, so the list resets at Cairo midnight
  // wherever the owner happens to be. One row per slot per day.
  await sql`CREATE TABLE IF NOT EXISTS pomodoros (
    id SERIAL PRIMARY KEY,
    day DATE NOT NULL,
    slot INTEGER NOT NULL,
    mode TEXT NOT NULL DEFAULT '',
    minutes INTEGER,
    note TEXT,
    done_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (day, slot)
  )`;
  await sql`CREATE INDEX IF NOT EXISTS pomodoros_day_idx ON pomodoros (day)`;

  // ---- clients system audit, 2026-12-21 ----
  // whose lesson a headstone was (G2): the client's own calendar feed tells them it is off
  await sql`ALTER TABLE cancelled_meetings ADD COLUMN IF NOT EXISTS client_id INTEGER`;
  // the client's calendar feed has its own key (50), separate from the page link; the previous one answers
  // "cancelled" lines only, so a rotated or archived feed empties itself in the calendar app
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS cal_token TEXT`;
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS cal_token_prev TEXT`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS clients_cal_token_idx ON clients (cal_token)`;
  // a short lock while a client's booking request is checked and saved (8/16)
  await sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS busy_until TIMESTAMPTZ`;
  // invoice numbers (34): given once, in order, per Dubai year. Invoices already paid keep the number they showed.
  await sql`ALTER TABLE portal_payments ADD COLUMN IF NOT EXISTS invoice_no TEXT`;
  await sql`UPDATE portal_payments SET invoice_no = 'AT-' || extract(year FROM coalesce(paid_at, created_at) AT TIME ZONE 'UTC')::int || '-' || lpad(id::text, 5, '0')
    WHERE invoice_no IS NULL AND status = 'completed' AND NOT coalesce(is_test, false)`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS portal_payments_invoice_no_idx ON portal_payments (invoice_no) WHERE invoice_no IS NOT NULL`;
  // the missed-lesson questions (also made by estate.js); the balance reads them, so they must exist
  await sql`CREATE TABLE IF NOT EXISTS missed_meetings (
    meeting_id INTEGER PRIMARY KEY,
    client_id INTEGER NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    who TEXT,
    extend_days INTEGER,
    answered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // a series sent twice (a double tap, a retry) is made once (36)
  await sql`CREATE TABLE IF NOT EXISTS meeting_keys (
    key TEXT PRIMARY KEY,
    status INTEGER,
    body JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // one session record per scheduled meeting (1). Records already saved are never touched: if two already point at
  // the same meeting the index is left out (the API's own check still refuses a third) and that is said once.
  const dup = await sql`SELECT meeting_id, count(*)::int AS n FROM client_sessions WHERE meeting_id IS NOT NULL GROUP BY meeting_id HAVING count(*) > 1 LIMIT 50`;
  if (!dup.length) await sql`CREATE UNIQUE INDEX IF NOT EXISTS client_sessions_meeting_uniq ON client_sessions (meeting_id) WHERE meeting_id IS NOT NULL`;
  else console.warn(`client_sessions: ${dup.length} meeting(s) already have more than one session record; the one-per-meeting index was not made (nothing was changed)`);
  // owner, 2026-12-21: nothing is written into another page's data by itself — each such change waits here as a
  // suggestion until it is approved or declined in a popup (see suggestions.js)
  await sql`CREATE TABLE IF NOT EXISTS suggestions (
    id SERIAL PRIMARY KEY,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL,
    client_id INTEGER,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ
  )`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS suggestions_pending_uniq ON suggestions (kind, ref) WHERE status = 'pending'`;
  await sql`CREATE INDEX IF NOT EXISTS suggestions_status_idx ON suggestions (status, created_at)`;
  // a lesson record counts toward the hours goal only once that is approved (true) — declined is false, not asked yet NULL
  await sql`ALTER TABLE client_sessions ADD COLUMN IF NOT EXISTS goal_ok BOOLEAN`;
  // ---- /goals: the year plan (owner, 2026-12-30: "goal for the year … under it every goal, which category …,
  // habits bonded with time like prayer, a 3D dashboard, prediction with an equation"). Read/written by api/goals.js?life=…
  // a category of the year (Religion, Health …) with its chosen 3D look
  await sql`CREATE TABLE IF NOT EXISTS life_cats (
    id SERIAL PRIMARY KEY,
    year INTEGER NOT NULL,
    name TEXT NOT NULL,
    icon TEXT, color TEXT, shape TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // a big goal of the year: 'sum' adds up its quarter goals and habit ticks; 'measure' is a reading (weight 90 → 78)
  // with a prediction: 'trend' (the readings' line), 'rate' (a fixed change a week) or 'formula' (an equation, vars)
  await sql`CREATE TABLE IF NOT EXISTS year_goals (
    id SERIAL PRIMARY KEY,
    cat_id INTEGER NOT NULL REFERENCES life_cats(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'sum',
    start_value NUMERIC, target NUMERIC, unit TEXT, deadline DATE,
    predict TEXT NOT NULL DEFAULT 'trend', rate NUMERIC, formula TEXT, vars JSONB NOT NULL DEFAULT '{}'::jsonb,
    icon TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS year_measures (
    year_goal_id INTEGER NOT NULL REFERENCES year_goals(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    value NUMERIC NOT NULL,
    PRIMARY KEY (year_goal_id, day)
  )`;
  // a quarter goal can sit under a year goal
  await sql`ALTER TABLE goals ADD COLUMN IF NOT EXISTS year_goal_id INTEGER REFERENCES year_goals(id) ON DELETE SET NULL`;
  // a habit: when (after a prayer, a fixed time, with every prayer, any time), how often, tick or a number,
  // and what a tick adds to (its own quarter goal, else the year goal's quarter goal of that day, else the year goal)
  await sql`CREATE TABLE IF NOT EXISTS habits (
    id SERIAL PRIMARY KEY,
    cat_id INTEGER NOT NULL REFERENCES life_cats(id) ON DELETE CASCADE,
    year_goal_id INTEGER REFERENCES year_goals(id) ON DELETE SET NULL,
    goal_id INTEGER REFERENCES goals(id) ON DELETE SET NULL,
    name TEXT NOT NULL, icon TEXT,
    timing TEXT NOT NULL DEFAULT 'any', prayer TEXT, rel TEXT, offset_min INTEGER, duration_min INTEGER, at_time TEXT,
    freq TEXT NOT NULL DEFAULT 'daily', days INTEGER[], per_week INTEGER, per_day INTEGER NOT NULL DEFAULT 1,
    input TEXT NOT NULL DEFAULT 'tick', value_unit TEXT, value_target NUMERIC,
    counts TEXT NOT NULL DEFAULT 'each', amount NUMERIC NOT NULL DEFAULT 1,
    active_from DATE, active_to DATE,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // 'quarter_hours': a number habit's day target is its category's weekly hours in the quarter of that day (/time),
  // shared over the days it is due (owner: "it depends on level with hours")
  await sql`ALTER TABLE habits ADD COLUMN IF NOT EXISTS target_from TEXT`;
  // a habit that stops once a year goal is reached ("job applications until I get the job"), and a follow-up habit
  // asked as many times a day as another habit was done follow_days before (owner: "smart: from my applications")
  await sql`ALTER TABLE habits ADD COLUMN IF NOT EXISTS until_goal_id INTEGER REFERENCES year_goals(id) ON DELETE SET NULL`;
  await sql`ALTER TABLE habits ADD COLUMN IF NOT EXISTS follow_habit_id INTEGER REFERENCES habits(id) ON DELETE SET NULL`;
  await sql`ALTER TABLE habits ADD COLUMN IF NOT EXISTS follow_days INTEGER`;
  // stops in the rest weeks between cycles (owner, 2026-12-30: only worship and health keep going then)
  await sql`ALTER TABLE habits ADD COLUMN IF NOT EXISTS rest_pause BOOLEAN NOT NULL DEFAULT false`;
  // one row per habit per day; goal_id = the quarter goal its contribution went into (null: the year goal itself)
  await sql`CREATE TABLE IF NOT EXISTS habit_log (
    habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    value NUMERIC,
    goal_id INTEGER REFERENCES goals(id) ON DELETE SET NULL,
    PRIMARY KEY (habit_id, day)
  )`;
  // (2027-01-01 audit) what the tick really added, kept with it: changing a habit's amount later no longer rewrites
  // the past, and the year goal a direct tick went to (a habit moved to another goal leaves its old ticks where they were)
  await sql`ALTER TABLE habit_log ADD COLUMN IF NOT EXISTS added NUMERIC`;
  await sql`ALTER TABLE habit_log ADD COLUMN IF NOT EXISTS ygoal_id INTEGER REFERENCES year_goals(id) ON DELETE SET NULL`;
  // what deleted habits had added straight to a year goal: deleting a habit keeps the progress it made
  await sql`ALTER TABLE year_goals ADD COLUMN IF NOT EXISTS kept NUMERIC NOT NULL DEFAULT 0`;
}

/* The schema's fingerprint: a hash of the migration code itself. A cold start reads one row and, when the
   database already has this exact schema, skips the 100-odd CREATE/ALTER statements (each a network round trip —
   seconds in all; owner, 2026-12-02: "page speed is affected"). Change the migrations and the hash changes, so
   they run once more, then the new stamp is written. */
const SCHEMA_V = crypto.createHash("sha1").update(migrate.toString() + ensureRoutineTables.toString()).digest("hex").slice(0, 16);
async function ready(sql) {
  try {
    const [row] = await sql`SELECT value FROM app_settings WHERE key = 'schema_v'`;
    if (row && row.value === SCHEMA_V) return;
  } catch { /* a fresh database: no settings table yet */ }
  await migrate(sql);
  await sql`INSERT INTO app_settings (key, value) VALUES ('schema_v', ${SCHEMA_V}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}

/** Returns the sql tag, guaranteed to have the schema in place. */
export async function db() {
  const sql = client();
  if (!_ready) _ready = ready(sql).catch((e) => { _ready = null; throw e; });
  await _ready;
  return sql;
}
