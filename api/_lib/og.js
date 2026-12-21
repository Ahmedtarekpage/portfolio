// The thumbnail when a client's link is shared (owner, 2026-12-02: "the thumbnail has to have my image and the
// client's image"). /c/<token> is served through /api/share?page=1, which puts this client's own preview in the
// page's tags; the picture itself comes from /api/share?token=…&do=og — Ahmed's photo and the client's, side by side.
import { ImageResponse } from "@vercel/og";

const SITE = () => process.env.SITE_URL || "https://ahmedtarek.tech";
const h = (type, props, ...children) => ({ type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } });
const first = (n) => String(n || "").trim().split(/\s+/)[0] || "";

let mine = null, icon = null;
const asData = async (path) => "data:image/png;base64," + Buffer.from(await (await fetch(`${SITE()}${path}`)).arrayBuffer()).toString("base64");
// Ahmed's illustrated portrait, cut out on transparent, and the pink app icon made from it
async function ahmedPhoto() { return mine || (mine = await asData("/assets/ahmed-avatar-cut.png")); }
async function ahmedIcon() { return icon || (icon = await asData("/assets/ahmed-logo-192.png")); }

let fonts = null;
async function loadFonts() {
  if (fonts) return fonts;
  const get = async (f) => Buffer.from(await (await fetch(`${SITE()}/assets/fonts/${f}`)).arrayBuffer());
  const [i6, i8, b8] = await Promise.all([get("og-Inter-wght-600.ttf"), get("og-Inter-wght-800.ttf"), get("og-Bricolage-Grotesque-wght-800.ttf")]);
  fonts = [{ name: "Inter", data: i6, weight: 600, style: "normal" }, { name: "Inter", data: i8, weight: 800, style: "normal" }, { name: "Bricolage", data: b8, weight: 800, style: "normal" }];
  return fonts;
}

function face(src, letter, size, border, tilt, inner) {
  return h("div", { style: { display: "flex", width: size, height: size, borderRadius: size, padding: 8, background: border, transform: `rotate(${tilt}deg)`, boxShadow: "0 30px 50px -18px rgba(18,17,23,.45)" } },
    h("div", { style: { display: "flex", width: size - 16, height: size - 16, borderRadius: size, overflow: "hidden", background: inner || "#fff", border: "6px solid #fff", alignItems: "center", justifyContent: "center" } },
      src ? h("img", { src, width: size - 28, height: size - 28, style: { width: size - 28, height: size - 28, objectFit: "cover", borderRadius: size } })
        : h("div", { style: { display: "flex", fontFamily: "Bricolage", fontSize: size * 0.42, fontWeight: 800, color: "#ff2e7e" } }, letter)));
}
const pill = (txt, bg, fg) => h("div", { style: { display: "flex", alignItems: "center", padding: "10px 18px", borderRadius: 99, background: bg, color: fg, fontSize: 20, fontWeight: 600, border: "2px solid rgba(255,46,126,.18)" } }, txt);

/** a 1200×630 PNG: Ahmed and the client side by side, their name, the brand */
export async function ogImage(client) {
  const [me, ic, fl] = await Promise.all([ahmedPhoto(), ahmedIcon(), loadFonts()]);
  const name = first(client.name) || "You";
  const photo = client.photo && /^data:image\/(jpeg|png);base64,/.test(client.photo) ? client.photo : null; // webp can't be drawn here
  const tree = h("div", { style: { width: 1200, height: 630, display: "flex", position: "relative", fontFamily: "Inter", color: "#121117", background: "#fff" } },
    // the ground: a pink glow on the right, a soft dot field on the left
    h("div", { style: { position: "absolute", right: -160, top: -120, width: 880, height: 880, borderRadius: 880, background: "radial-gradient(circle, #ffd3e5 0%, #ffe8f1 45%, rgba(255,255,255,0) 70%)" } }),
    h("div", { style: { position: "absolute", left: 0, top: 0, width: 640, height: 630, backgroundImage: "radial-gradient(circle, #f3d7e3 1.6px, transparent 1.7px)", backgroundSize: "28px 28px", opacity: 0.7 } }),
    // left: brand, headline, what's inside
    h("div", { style: { display: "flex", flexDirection: "column", justifyContent: "space-between", width: 640, padding: "58px 0 54px 70px" } },
      h("div", { style: { display: "flex", alignItems: "center" } },
        h("img", { src: ic, width: 60, height: 60, style: { width: 60, height: 60, borderRadius: 16, objectFit: "cover" } }),
        h("div", { style: { display: "flex", flexDirection: "column", marginLeft: 16 } },
          h("div", { style: { display: "flex", fontSize: 27, fontWeight: 800 } }, "Lessons", h("span", { style: { color: "#ff2e7e", marginLeft: 8 } }, "with Ahmed")),
          h("div", { style: { display: "flex", fontSize: 15, fontWeight: 600, letterSpacing: 3, color: "#7a798c", marginTop: 4 } }, "AHMED TAREK · PRIVATE TUTOR"))),
      h("div", { style: { display: "flex", flexDirection: "column" } },
        h("div", { style: { display: "flex", fontSize: 22, fontWeight: 800, color: "#ff2e7e", letterSpacing: 2, marginBottom: 10 } }, "PRIVATE PAGE"),
        h("div", { style: { display: "flex", flexDirection: "column", fontFamily: "Bricolage", fontSize: name.length > 9 ? 66 : 78, fontWeight: 800, lineHeight: 1, letterSpacing: -2 } },
          h("span", null, `${name},`), h("span", { style: { color: "#ff2e7e" } }, "your lessons"), h("span", null, "are here.")),
        h("div", { style: { display: "flex", gap: 10, marginTop: 26 } }, pill("📅 Book", "#fff", "#121117"), pill("💬 Chat", "#fff", "#121117"), pill("⏳ Hours", "#fff", "#121117"))),
      h("div", { style: { display: "flex", alignItems: "center", fontSize: 21, fontWeight: 800 } }, "ahmedtarek.tech", h("div", { style: { display: "flex", marginLeft: 14, width: 10, height: 10, borderRadius: 10, background: "#25d366" } }), h("span", { style: { marginLeft: 8, fontSize: 18, fontWeight: 600, color: "#4d4c5c" } }, "Ahmed replies here"))),
    // right: the two of them, overlapping
    h("div", { style: { display: "flex", position: "absolute", right: 60, top: 92, width: 520, height: 460 } },
      h("div", { style: { display: "flex", position: "absolute", left: 0, top: 0 } }, face(me, "A", 300, "linear-gradient(160deg,#121117,#4a4958)", -4, "linear-gradient(160deg,#ff8fb8,#ff2e7e)")),
      h("div", { style: { display: "flex", position: "absolute", right: 0, bottom: 0 } }, face(photo, name.charAt(0).toUpperCase(), 280, "linear-gradient(160deg,#ff2e7e,#ff9cc2)", 5)),
      h("div", { style: { display: "flex", position: "absolute", left: 96, top: 282, padding: "10px 18px", borderRadius: 16, background: "#121117", color: "#fff", fontSize: 21, fontWeight: 800, boxShadow: "0 18px 30px -14px rgba(0,0,0,.5)" } }, "Ahmed"),
      h("div", { style: { display: "flex", position: "absolute", right: 96, bottom: -18, padding: "10px 18px", borderRadius: 16, background: "#ff2e7e", color: "#fff", fontSize: 21, fontWeight: 800, boxShadow: "0 18px 30px -14px rgba(255,46,126,.7)" } }, name),
      h("div", { style: { display: "flex", position: "absolute", left: 232, top: 196, width: 76, height: 76, borderRadius: 76, background: "#fff", color: "#ff2e7e", fontSize: 38, fontWeight: 800, alignItems: "center", justifyContent: "center", boxShadow: "0 14px 30px -10px rgba(255,46,126,.55)" } }, "🤝")));
  const img = new ImageResponse(tree, { width: 1200, height: 630, fonts: fl, emoji: "twemoji" });
  return Buffer.from(await img.arrayBuffer());
}

/** the page for /c/<token>, with this client's preview in its tags */
export async function sharePage(client, token) {
  const r = await fetch(`${SITE()}/share.html`);
  let html = await r.text();
  const name = first(client.name);
  const v = String((client.photo || "").length) + "-" + String(client.name || "").length;
  const img = `${SITE()}/api/share?token=${encodeURIComponent(token)}&do=og&v=${v}`;
  const title = `${name ? name + "'s" : "Your"} lessons with Ahmed Tarek`;
  // replacer functions, never replacement strings: a name can't use $-patterns to inject markup
  const at = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const put = (re, val) => { html = html.replace(re, (_, a, b) => a + at(val) + b); };
  put(/(<meta property="og:image" content=")[^"]*(")/, img);
  put(/(<meta name="twitter:image" content=")[^"]*(")/, img);
  put(/(<meta property="og:title" content=")[^"]*(")/, title);
  put(/(<meta name="twitter:title" content=")[^"]*(")/, title);
  put(/(<meta property="og:image:alt" content=")[^"]*(")/, "Ahmed Tarek and " + (name || "you"));
  return html;
}
