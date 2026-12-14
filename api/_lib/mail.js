// The newsletter: what an email looks like, and how it leaves the building.
//
// Two providers are understood, and whichever key is present is the one used.
// Brevo is first because it is the one that can be sending today: it verifies
// a single sender address by emailing you a link, so no DNS record has to
// exist before the first email goes out. Resend is better long-term but wants
// the whole domain verified first.
//
//   BREVO_API_KEY     xkeysib-...   brevo.com -> SMTP & API -> API keys
//   RESEND_API_KEY    re_...        resend.com/api-keys
//   NEWSLETTER_FROM   Ahmed Tarek <newsletter@ahmedtarek.tech>
//
// NEWSLETTER_FROM has to be an address the provider has accepted — a verified
// single sender for Brevo, an address on a verified domain for Resend — or the
// provider refuses the send. Without any key nothing is sent and the dashboard
// says so in plain words rather than failing silently.

const ACCENT = "#7263c9";
const ACCENT_DARK = "#5e50b5";
const INK = "#17181f";
const MUTED = "#5c5e70";
const LINE = "#e4e5ee";
const TINT = "#efedfb";

/** "Ahmed Tarek <a@b.com>" -> { name, email }; a bare address works too. */
export function parseFrom(value) {
  const m = /^\s*(.*?)\s*<\s*([^>]+?)\s*>\s*$/.exec(String(value || ""));
  if (m) return { name: m[1].replace(/^"|"$/g, "") || "Ahmed Tarek", email: m[2] };
  return { name: "Ahmed Tarek", email: String(value || "").trim() };
}

export function mailConfig() {
  const from = process.env.NEWSLETTER_FROM || "Ahmed Tarek <newsletter@ahmedtarek.tech>";
  const provider = process.env.BREVO_API_KEY ? "brevo"
    : process.env.RESEND_API_KEY ? "resend"
    : null;
  return {
    configured: !!provider,
    provider,
    from,
    fromEmail: parseFrom(from).email,
    replyTo: process.env.NEWSLETTER_REPLY_TO || "se.ahmedtprofile@gmail.com",
  };
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* Body text is written as plain paragraphs separated by blank lines — the way
   anyone writes an email. Bold is **asterisks**, the same convention the
   content dashboard already uses, and a line that is just "- something"
   becomes a bullet. Nothing here asks anyone to write HTML. */
function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, `<strong style="font-weight:600;color:${INK};">$1</strong>`)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      `<a href="$2" style="color:${ACCENT_DARK};text-decoration:underline;">$1</a>`)
    .replace(/\n/g, "<br />");
}

function paragraphs(body) {
  const blocks = String(body || "").replace(/\r\n/g, "\n").split(/\n{2,}/);
  const out = [];
  for (const raw of blocks) {
    const block = raw.trim();
    if (!block) continue;
    const lines = block.split("\n");
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
      const li = lines
        .map((l) => `<li style="margin:0 0 8px 0;">${inline(l.replace(/^\s*[-•]\s+/, ""))}</li>`)
        .join("");
      out.push(
        `<ul style="margin:0 0 20px 0;padding:0 0 0 22px;font-size:16px;line-height:1.7;color:${MUTED};">${li}</ul>`
      );
      continue;
    }
    out.push(
      `<p style="margin:0 0 20px 0;font-size:16px;line-height:1.7;color:${MUTED};">${inline(block)}</p>`
    );
  }
  return out.join("");
}

/**
 * The full email. `unsubUrl` is per-recipient, so every copy carries its own
 * one-click way out — which is also what keeps the mail out of spam folders.
 */
export function renderEmail({ heading, body, ctaLabel, ctaUrl, preheader, unsubUrl, siteUrl, kicker, footerNote }) {
  const site = siteUrl || "https://ahmedtarek.tech";
  const cta = ctaLabel && ctaUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 28px 0;">
         <tr><td style="border-radius:999px;background:${ACCENT};">
           <a href="${esc(ctaUrl)}" style="display:inline-block;padding:14px 30px;font-family:Inter,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;">${esc(ctaLabel)}</a>
         </td></tr>
       </table>`
    : "";

  const unsub = unsubUrl
    ? `<a href="${esc(unsubUrl)}" style="color:${MUTED};text-decoration:underline;">Unsubscribe</a>`
    : "";

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(heading || "The Track")}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f9;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader || "")}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f4f4f9;padding:32px 16px;">
<tr><td align="center">

  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${LINE};border-radius:18px;overflow:hidden;font-family:Inter,Helvetica,Arial,sans-serif;">

    <tr><td style="padding:26px 36px 22px 36px;border-bottom:1px solid ${LINE};background:${TINT};">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="padding-right:10px;">
          <img src="${site}/logo/favicon-64.png" width="34" height="34" alt="" style="display:block;border-radius:8px;" />
        </td>
        <td style="font-size:15px;font-weight:600;color:${INK};">
          Ahmed Tarek
          <div style="font-size:12px;font-weight:400;color:${MUTED};letter-spacing:.06em;text-transform:uppercase;">${esc(kicker || "The Track")}</div>
        </td>
      </tr></table>
    </td></tr>

    <tr><td style="padding:36px 36px 8px 36px;">
      ${heading ? `<h1 style="margin:0 0 20px 0;font-size:27px;line-height:1.25;font-weight:600;color:${INK};">${inline(heading)}</h1>` : ""}
      ${paragraphs(body)}
      ${cta}
    </td></tr>

    <tr><td style="padding:22px 36px 30px 36px;border-top:1px solid ${LINE};font-size:12px;line-height:1.7;color:${MUTED};">
      ${footerNote ? esc(footerNote) : `You are getting this because you subscribed at
      <a href="${site}" style="color:${ACCENT_DARK};text-decoration:none;">ahmedtarek.tech</a>.`}
      ${unsub ? unsub + " any time." : ""}
      <div style="margin-top:8px;">© Ahmed Tarek · Dubai, working globally</div>
    </td></tr>

  </table>

</td></tr></table>
</body></html>`;
}

/** Plain-text twin, so the message is readable anywhere and scores better. */
export function renderText({ heading, body, ctaLabel, ctaUrl, unsubUrl, footerNote }) {
  const lines = [];
  if (heading) lines.push(heading, "");
  // a plain-text reader has no links, so "[words](address)" becomes "words: address"
  lines.push(String(body || "").replace(/\*\*/g, "").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1: $2"));
  if (ctaLabel && ctaUrl) lines.push("", `${ctaLabel}: ${ctaUrl}`);
  lines.push("", "—", footerNote || "You subscribed at ahmedtarek.tech.");
  if (unsubUrl) lines.push(`Unsubscribe: ${unsubUrl}`);
  return lines.join("\n");
}

/* Providers differ in the one thing that matters here: whether a single
   request can carry a different body per recipient. Resend's batch endpoint
   can, so sixty emails are one call — which also keeps clear of its two
   requests a second. Brevo cannot vary the unsubscribe header per message
   version, so each recipient is its own request, run a few at a time. */

async function post(url, headers, payload) {
  let r;
  try {
    r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    return { ok: false, error: `Could not reach the email service: ${e.message}` };
  }
  const text = await r.text();
  if (r.ok) return { ok: true };
  let msg = text.slice(0, 300);
  try {
    const j = JSON.parse(text);
    msg = j.message || j.error || msg;
  } catch { /* keep the raw body */ }
  return { ok: false, error: `The email service refused the send (${r.status}): ${msg}` };
}

/** Run tasks a few at a time — enough to be quick, not enough to be rate-limited. */
async function pool(items, limit, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += limit) {
    out.push(...await Promise.all(items.slice(i, i + limit).map(fn)));
  }
  return out;
}

async function sendResend(key, messages) {
  // the batch endpoint takes no attachments: messages carrying files go one by one (attachments: [{ filename, content: base64 }])
  const withFiles = messages.filter((m) => m.attachments && m.attachments.length);
  if (withFiles.length) {
    const rs = await pool(withFiles, 4, ({ attachments, ...m }) => post("https://api.resend.com/emails", { Authorization: `Bearer ${key}` }, { ...m, attachments }));
    const rest = messages.filter((m) => !(m.attachments && m.attachments.length));
    const r2 = rest.length ? await sendResend(key, rest) : { sent: 0, failed: 0 };
    const ok = rs.filter((x) => x.ok).length, bad = rs.find((x) => !x.ok);
    return { sent: ok + r2.sent, failed: rs.length - ok + r2.failed, error: (bad && bad.error) || r2.error };
  }
  const r = await post("https://api.resend.com/emails/batch", { Authorization: `Bearer ${key}` }, messages);
  return r.ok
    ? { sent: messages.length, failed: 0 }
    : { sent: 0, failed: messages.length, error: r.error };
}

async function sendBrevo(key, messages) {
  const results = await pool(messages, 8, (m) => {
    const sender = parseFrom(m.from);
    return post("https://api.brevo.com/v3/smtp/email", { "api-key": key }, {
      sender,
      replyTo: { email: m.reply_to || sender.email },
      to: m.to.map((email) => ({ email })),
      subject: m.subject,
      htmlContent: m.html,
      textContent: m.text,
      headers: m.headers,
      ...(m.attachments && m.attachments.length ? { attachment: m.attachments.map((a) => ({ name: a.filename, content: a.content })) } : {}),
    });
  });
  const sent = results.filter((x) => x.ok).length;
  const bad = results.find((x) => !x.ok);
  return { sent, failed: results.length - sent, error: bad ? bad.error : undefined };
}

/**
 * Hand a chunk of already-rendered messages to whichever provider is
 * configured. Returns { sent, failed, error } and never throws for a rejected
 * send — a campaign half-delivered still needs to report what it managed.
 */
export async function sendBatch(messages) {
  if (!messages.length) return { sent: 0, failed: 0 };
  const brevo = process.env.BREVO_API_KEY;
  const resend = process.env.RESEND_API_KEY;
  if (brevo) return sendBrevo(brevo, messages);
  if (resend) return sendResend(resend, messages);
  return { sent: 0, failed: messages.length, error: "No email service is configured." };
}
