// 自研最小 OOXML (.xlsx) 写入：stored（不压缩）ZIP + inlineStr 单元格，零依赖、纯本地。
// 单元格文本做 XML 转义与公式注入防护（以 = + - @ 开头加前导单引号语义：inlineStr 本身非公式，再加空格保险）。

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(data: Uint8Array): number {
  let c = 0xFFFFFFFF;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const colName = (i: number) => { let s = ''; let n = i + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

export function sheetXml(rows: string[][]): string {
  const body = rows.map((row, ri) =>
    `<row r="${ri + 1}">` + row.map((cell, ci) => {
      const v = /^[=+\-@]/.test(cell) ? "'" + cell : cell;
      return `<c r="${colName(ci)}${ri + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join('') + '</row>').join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

interface ZipEntry { name: string; data: Uint8Array }
export function zipStore(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = []; const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: number) => new Uint8Array([v & 0xFF, (v >>> 8) & 0xFF]);
  const u32 = (v: number) => new Uint8Array([v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]);
  const push = (arr: Uint8Array[], b: Uint8Array) => arr.push(b);
  for (const e of entries) {
    const nameB = enc.encode(e.name); const crc = crc32(e.data);
    const local: Uint8Array[] = [];
    push(local, u32(0x04034B50)); push(local, u16(20)); push(local, u16(0x0800)); // UTF-8 flag
    push(local, u16(0)); push(local, u16(0)); push(local, u16(0x21)); // method/time/date(1980)
    push(local, u32(crc)); push(local, u32(e.data.length)); push(local, u32(e.data.length));
    push(local, u16(nameB.length)); push(local, u16(0)); push(local, nameB); push(local, e.data);
    const localLen = local.reduce((a, b) => a + b.length, 0);
    chunks.push(...local);
    const cen: Uint8Array[] = [];
    push(cen, u32(0x02014B50)); push(cen, u16(20)); push(cen, u16(20)); push(cen, u16(0x0800));
    push(cen, u16(0)); push(cen, u16(0)); push(cen, u16(0x21));
    push(cen, u32(crc)); push(cen, u32(e.data.length)); push(cen, u32(e.data.length));
    push(cen, u16(nameB.length)); push(cen, u16(0)); push(cen, u16(0)); push(cen, u16(0)); push(cen, u16(0));
    push(cen, u32(0)); push(cen, u32(offset)); push(cen, nameB);
    central.push(...cen);
    offset += localLen;
  }
  const centralLen = central.reduce((a, b) => a + b.length, 0);
  const end: Uint8Array[] = [];
  push(end, u32(0x06054B50)); push(end, u16(0)); push(end, u16(0));
  push(end, u16(entries.length)); push(end, u16(entries.length));
  push(end, u32(centralLen)); push(end, u32(offset)); push(end, u16(0));
  const all = [...chunks, ...central, ...end];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0; for (const b of all) { out.set(b, p); p += b.length; }
  return out;
}

export function buildXlsx(rows: string[][], sheetName = '断行结果'): Uint8Array {
  const enc = new TextEncoder();
  const safeName = esc(sheetName.slice(0, 31) || 'Sheet1');
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`) },
    { name: '_rels/.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { name: 'xl/workbook.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${safeName}" sheetId="1" r:id="rId1"/></sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`) },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml(rows)) },
  ]);
}
