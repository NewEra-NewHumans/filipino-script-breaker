import { describe, it, expect} from 'vitest';
import { DEFAULT_SETTINGS, cleanText, segmentText, breakSrtLines, makeSrt, exportJson, exportTsv, parseTable, tagalogNumber, ENCLITICS, BAD_END} from '../src/lib/breaker';

const S = {...DEFAULT_SETTINGS};
const SAMPLE = 'Mahal kong mga kapatid, huwag kayong matakot sapagkat ang Diyos ay kasama ninyo sa bawat araw. ' +
'Sabi sa Juan 3:16, gayon na lamang ang pag-ibig ng Diyos sa sanlibutan kaya ibinigay niya ang kanyang bugtong na Anak. ' +
'Kung ikaw ay pagod na pagod na at tila wala nang pag-asa, lumapit ka sa Panginoon nang may pananampalataya. ' +
'Ang Espiritu Santo ang gagabay sa iyo, magbibigay ng kapayapaan sa iyong puso, at magpapalakas sa iyo sa gitna ng pagsubok. Amen.';

describe('菲律宾语数字转写', () => {
it('基本数字', () => {
expect(tagalogNumber(3)).toBe('tatlo');
expect(tagalogNumber(16)).toBe('labing-anim');
expect(tagalogNumber(25)).toBe("dalawampu't lima");
expect(tagalogNumber(100)).toBe('isang daan');
expect(tagalogNumber(2026)).toContain('libo');
});
it('经文与百分比', () => {
const t = cleanText('Juan 3:16 at 100% na pag-ibig.', S);
expect(t).toContain('kabanata tatlo, talata labing-anim');
expect(t).toContain('isang daan porsiyento');
expect(t).not.toMatch(/\d/);
});
});

describe('清洗', () => {
it('去杂质、句中标点、逗号后小写、专名保留', () => {
const t = cleanText('“Huwag kang matakot; Sapagkat kasama mo ang Diyos!”', S);
expect(t).not.toMatch(/[“”;]/);
expect(t).toContain('Diyos');
});
});

describe('智能分段验收（菲律宾语样例）', () => {
const segs = segmentText(SAMPLE, S);
it('分段数合理、每段不超10秒档上限', () => {
expect(segs.length).toBeGreaterThanOrEqual(3);
for (const g of segs) { expect(g.chars).toBeLessThanOrEqual(150); expect([6, 8, 10]).toContain(g.seconds);}
});
it('段首不以 enclitic 起头、段尾不以虚词收尾', () => {
for (const g of segs) {
const words = g.text.replace(/[.!?]+$/, '').split(/\s+/);
expect(ENCLITICS.has(words[0].toLowerCase())).toBe(false);
expect(BAD_END.has(words[words.length - 1].toLowerCase())).toBe(false);
}
});
it('专名短语不被拆段、Amen 不成孤儿段', () => {
expect(segs.some(g => g.text.includes('Espiritu Santo'))).toBe(true);
expect(segs.every(g => g.words > 3)).toBe(true);
expect(segs[segs.length - 1].text).toContain('Amen');
});
it('台词无阿拉伯数字、单行、句尾标点', () => {
for (const g of segs) { expect(g.text).not.toMatch(/\d|\n/); expect(g.text).toMatch(/[.!?]$/);}
});
it('SRT 时间连续、每行不超上限', () => {
const srt = makeSrt(segs);
expect(srt).toContain('-->');
for (const g of segs) for (const l of g.srtLines) expect(l.length).toBeLessThanOrEqual(42);
for (let i = 1; i < segs.length; i++) expect(segs[i].start).toBe(segs[i - 1].end);
});
it('导出 JSON/TSV 兼容火狐多账户导入格式', () => {
const j = JSON.parse(exportJson(segs, S));
expect(j.type).toBe('FLOW_OMNI_TEXT_V1');
expect(j.rows[0]).toMatchObject({ firstFrame: '01', shot: '1-1', asset: '素材'});
expect(j.rows[0].prompt.split('\n')).toHaveLength(3);
const tsv = exportTsv(segs, S);
expect(tsv.charCodeAt(0)).not.toBe(0xfeff);
expect(tsv).toContain('\t素材\t'); expect(tsv.startsWith('01\t\t1-1\t"')).toBe(true);
});
it('闭眼强制素材、3图强制素材、尾帧强制帧', () => {
expect(segmentText(SAMPLE, {...S, closedEyes: true})[0].asset).toBe('素材');
expect(segmentText(SAMPLE, {...S, imageCount: 3, assetMode: '帧'})[0].asset).toBe('素材');
expect(segmentText(SAMPLE, {...S, lastFrame: '02'})[0].asset).toBe('帧');
});
});

describe('SRT 断行', () => {
it('enclitic 不单独起第二行', () => {
const lines = breakSrtLines('Huwag kang matakot sapagkat kasama mo ang Diyos palagi', 30);
expect(lines.length).toBe(2);
expect(ENCLITICS.has(lines[1].split(/\s+/)[0].toLowerCase())).toBe(false);
});
});

describe('表格导入', () => {
it('TSV 两列与 CSV 引号', () => {
expect(parseTable('标题1\tMahal kong kapatid, manalig ka sa Diyos.')).toEqual([{ title: '标题1', text: 'Mahal kong kapatid, manalig ka sa Diyos.'}]);
expect(parseTable('"a,b","Mahal kong kapatid, manalig ka."')[0].text).toContain('Mahal');
});
});

import { sanitizeSettings, DEFAULT_SETTINGS as DS } from '../src/lib/breaker';
describe('security regressions', () => {
  it('sanitizes tampered settings', () => {
    const s = sanitizeSettings({ charsPerSecond: -5, tierSeconds: 'x', assetMode: 'evil', protectedPhrases: [1, 'ok'], imageCount: 99 });
    expect(s.charsPerSecond).toBe(8); expect(s.tierSeconds).toEqual(DS.tierSeconds);
    expect(s.assetMode).toBe('auto'); expect(s.protectedPhrases).toEqual(['ok']); expect(s.imageCount).toBe(4);
  });
  it('escapes TSV formula injection', () => {
    const segs = segmentText('Mahal kong mga kapatid huwag kayong matakot sapagkat kasama ninyo ang Diyos.', DS);
    expect(exportTsv(segs, { ...DS, firstFrame: '=cmd' })).toContain("'=cmd");
  });
  it('segments long text without hanging', () => {
    const long = 'Mahal kong mga kapatid huwag kayong matakot sapagkat ang Diyos ay kasama ninyo. '.repeat(300);
    const t0 = Date.now(); const segs = segmentText(long, DS);
    expect(segs.length).toBeGreaterThan(50); expect(Date.now() - t0).toBeLessThan(5000);
  });
});
