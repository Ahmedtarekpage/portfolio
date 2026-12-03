// A tiny .xlsx writer (no dependency): sheets of rows, right-to-left, a few coloured styles.
// Used by the estate statement's Excel attachment (estate.js).
//   xlsx([{ name, rtl, widths: [..], rows: [[cell, ...], ...] }]) -> Buffer
// A cell is a string, a number, null, or { v, s } where s is a style name from STYLES.
import zlib from "node:zlib";

// fills/fonts are indexed below; each style = [fontId, fillId, numFmtId, borderId, horizontal align]
const FILLS = ["none", "gray125", "1F2937", "FDE2E1", "EDE4FF", "DCEBFF", "FFEBD2", "E8E8EE", "D8F5E6", "FFF4C2", "EFEDFB"];
const STYLES = {
  def: [0, 0, 0, 0], head: [1, 2, 0, 1, "center"], title: [2, 10, 0, 0], bold: [3, 0, 0, 1], cell: [0, 0, 0, 1],
  money: [3, 0, 4, 1], hours: [0, 0, 2, 1, "center"], total: [3, 8, 4, 1], totalLbl: [3, 8, 0, 1],
  card: [0, 3, 0, 1, "center"], tabby: [0, 4, 0, 1, "center"], loan: [0, 5, 0, 1, "center"], person: [0, 6, 0, 1, "center"], other: [0, 7, 0, 1, "center"],
  cur: [3, 9, 0, 1, "center"], note: [4, 0, 0, 0], student: [0, 8, 0, 1, "center"],
};
const NAMES = Object.keys(STYLES);

function esc(s) { return String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""); }
function col(i) { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

function sheetXml(sh) {
  const rows = sh.rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((c, ci) => {
    if (c == null) return "";
    const o = typeof c === "object" ? c : { v: c };
    const ref = col(ci) + (ri + 1), s = NAMES.indexOf(o.s || (typeof o.v === "number" ? "cell" : "cell"));
    if (typeof o.v === "number") return `<c r="${ref}" s="${s}"><v>${o.v}</v></c>`;
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(o.v ?? "")}</t></is></c>`;
  }).join("") + `</row>`).join("");
  const cols = sh.widths ? `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${sh.rtl ? ' rightToLeft="1"' : ""}/></sheetViews>${cols}<sheetData>${rows}</sheetData></worksheet>`;
}

function stylesXml() {
  const fonts = `<fonts count="5"><font><sz val="12"/><name val="Arial"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="15"/><color rgb="FF17181F"/><name val="Arial"/></font><font><b/><sz val="12"/><name val="Arial"/></font><font><i/><sz val="11"/><color rgb="FF5C5E70"/><name val="Arial"/></font></fonts>`;
  const fills = `<fills count="${FILLS.length}">` + FILLS.map((f) => f === "none" || f === "gray125" ? `<fill><patternFill patternType="${f}"/></fill>` : `<fill><patternFill patternType="solid"><fgColor rgb="FF${f}"/></patternFill></fill>`).join("") + `</fills>`;
  const borders = `<borders count="2"><border/><border><left style="thin"><color rgb="FFE4E5EE"/></left><right style="thin"><color rgb="FFE4E5EE"/></right><top style="thin"><color rgb="FFE4E5EE"/></top><bottom style="thin"><color rgb="FFE4E5EE"/></bottom></border></borders>`;
  const xfs = `<cellXfs count="${NAMES.length}">` + NAMES.map((n) => { const [f, fi, nf, b, al] = STYLES[n]; return `<xf xfId="0" numFmtId="${nf}" fontId="${f}" fillId="${fi}" borderId="${b}" applyFont="1" applyFill="1" applyNumberFormat="1" applyBorder="1"${al ? ` applyAlignment="1"><alignment horizontal="${al}" vertical="center"/></xf>` : "/>"}`; }).join("") + `</cellXfs>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fonts}${fills}${borders}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${xfs}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

// ---- a "stored" (uncompressed is fine, but we deflate) zip ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(files) {
  const parts = [], central = []; let off = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text, "utf8"), data = zlib.deflateRawSync(raw), nm = Buffer.from(name, "utf8"), crc = crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, data);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, nm);
    off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

export function xlsx(sheets) {
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name).slice(0, 31)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  return zip([
    ["[Content_Types].xml", ct], ["_rels/.rels", rels], ["xl/workbook.xml", wb], ["xl/_rels/workbook.xml.rels", wbRels], ["xl/styles.xml", stylesXml()],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}
