/* light.js — the light look for everything written in styles.css (made for a dark page, with fixed colours).
   Instead of a second 160 KB stylesheet that would drift, the loaded rules are re-inked in place and put back on "dark".
   The debt cards keep their own colours: they are pictures of cards. ui2.css has its own light variables. */
const SKIP = /\.dc\b|\.dc-|\.deck|\.dav|\.shark|\.toast|\.dfree|\.bg\b|\.splash/, saved = [];
const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, RGB = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/g;
const out = (r, g, b, a) => a < 1 ? `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})` : `rgb(${r}, ${g}, ${b})`;
const al = a => a == null ? 1 : String(a).endsWith('%') ? parseFloat(a) / 100 : +a;
function ink(prop, r, g, b, a) {
  const hi = Math.max(r, g, b), sat = hi - Math.min(r, g, b), L = lum(r, g, b), grey = sat < 48 || (L < 0.25 && sat < 90);
  if (prop.includes('shadow')) return out(22, 32, 58, a * (L < 0.3 ? 0.3 : 0.15));
  if (prop === 'color' || prop === 'fill' || prop === 'stroke' || prop.includes('text-')) {
    if (grey) return L > 0.45 ? (L > 0.8 ? out(22, 32, 58, Math.max(a, 0.75)) : out(85, 97, 124, 1)) : out(r, g, b, a);
    if (L <= 0.36) return out(r, g, b, a);
    const k = 0.3 / L; return out(Math.round(r * k), Math.round(g * k), Math.round(b * k), a); // same hue, dark enough to read on white
  }
  if (grey && L > 0.6) return a < 0.6 ? out(22, 32, 58, Math.min(0.2, a * 0.75)) : out(r, g, b, a);
  if (grey) return a < 0.5 ? out(22, 32, 58, a * 0.2) : prop.includes('border') || prop.includes('outline') ? out(213, 220, 235, a) : out(255, 255, 255, a);
  return out(r, g, b, a);
}
function walk(rules) {
  for (const r of rules) {
    if (r.cssRules?.length) walk(r.cssRules);
    if (!r.style || !r.selectorText || SKIP.test(r.selectorText) || r.selectorText === ':root') continue;
    for (const p of [...r.style]) { const v = r.style.getPropertyValue(p); if (!v.includes('rgb')) continue;
      const n = v.replace(RGB, (_, x, y, z, a) => ink(p, +x, +y, +z, al(a))); if (n !== v) { const pr = r.style.getPropertyPriority(p); saved.push([r.style, p, v, pr]); r.style.setProperty(p, n, pr); } }
  }
}
export function light(on) {
  if (on && !saved.length) { const s = [...document.styleSheets].find(x => /\/styles\.css/.test(x.href || '')); if (s) walk(s.cssRules); }
  if (!on) while (saved.length) { const [st, p, v, pr] = saved.pop(); st.setProperty(p, v, pr); }
}
