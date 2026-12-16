// 菲律宾语（Tagalog / Taglish / 菲律宾英语）文案清洗、智能分段、SRT 断行与提示词生成。
// 全部本地纯函数，零联网。规则自研：enclitic 小词不单独起行、虚词不收尾、专名/固定短语保护、DP 均衡分段。
// v0.2.0：时长档上下限字符+单档禁用、4 种分段模式、断行精细开关、清洗开关、装饰数字还原、
// 粘贴拆分 4 方式、带换行单元格精确解析、手动分段重建、批量回填列。

export type SegmentMode = 'smart' | 'gentle' | 'strict10' | 'strict8';
export type PasteMode = 'smart' | 'excel' | 'merge' | 'blank' | 'line';
export interface TierBound { seconds: number; minChars: number; maxChars: number; enabled: boolean}

export interface Settings {
charsPerSecond: number;
tierSeconds: number[]; // 兼容旧版：由 tierBounds 同步
tierBounds: TierBound[];
segmentMode: SegmentMode;
wholeSentenceFirst: boolean;
naturalBreakLong: boolean;
protectStructure: boolean;
autoProcess: boolean;
srtLineChars: number;
cleanPunctuation: boolean;
midPunctChars: string;
removeEmoji: boolean;
collapseSpaces: boolean;
mergePeriods: boolean;
decorativeNumbers: boolean;
markdownClean: boolean;
numbersToWords: boolean;
scripture: boolean;
protectedPhrases: string[];
assetMode: 'auto' | '素材' | '帧';
imageCount: number;
firstFrame: string;
lastFrame: string;
closedEyes: boolean;
voiceLock: string;
speaker: string;
pasteMode: PasteMode;
startNumber: number;
}

export const DEFAULT_TIER_BOUNDS: TierBound[] = [
{ seconds: 6, minChars: 55, maxChars: 90, enabled: true},
{ seconds: 8, minChars: 80, maxChars: 120, enabled: true},
{ seconds: 10, minChars: 100, maxChars: 150, enabled: true},
];

export const DEFAULT_SETTINGS: Settings = {
charsPerSecond: 15, tierSeconds: [6, 8, 10],
tierBounds: DEFAULT_TIER_BOUNDS.map(t => ({...t})),
segmentMode: 'smart', wholeSentenceFirst: true, naturalBreakLong: true,
protectStructure: true, autoProcess: true, srtLineChars: 42,
cleanPunctuation: true, midPunctChars: ';:…—–',
removeEmoji: true, collapseSpaces: true, mergePeriods: true,
decorativeNumbers: true, markdownClean: true,
numbersToWords: true, scripture: true, protectedPhrases: [],
assetMode: 'auto', imageCount: 1, firstFrame: '01', lastFrame: '',
closedEyes: false, voiceLock: '', speaker: '画面前景讲者本人',
pasteMode: 'smart', startNumber: 1,
};

const bool = (v: unknown, d: boolean) => typeof v === 'boolean'? v: d;

// localStorage 设置不可信：逐字段校验钳制，防损坏/篡改值导致崩溃或异常分段。
export function sanitizeSettings(raw: unknown): Settings {
const r = (raw && typeof raw === 'object')? raw as Record<string, unknown>: {};
const num = (v: unknown, d: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v)? Math.min(hi, Math.max(lo, v)): d;
const str = (v: unknown, d: string, max = 2000) => typeof v === 'string'? v.slice(0, max): d;
let bounds: TierBound[] = [];
if (Array.isArray(r.tierBounds)) {
bounds = r.tierBounds.filter((t): t is Record<string, unknown> =>!!t && typeof t === 'object').slice(0, 8).map(t => {
const seconds = num(t.seconds, 8, 1, 120);
const maxChars = Math.round(num(t.maxChars, seconds * 15, 20, 2000));
const minChars = Math.round(Math.min(maxChars, num(t.minChars, Math.round(maxChars * 0.65), 0, 2000)));
return { seconds, minChars, maxChars, enabled: t.enabled!== false};
});
}
if (!bounds.length && Array.isArray(r.tierSeconds)) {
bounds = r.tierSeconds.filter((v): v is number => typeof v === 'number' && v > 0 && v <= 120).slice(0, 8)
.map(sec => ({ seconds: sec, minChars: Math.round(sec * 15 * 0.65), maxChars: Math.round(sec * 15), enabled: true}));
}
if (!bounds.length) bounds = DEFAULT_TIER_BOUNDS.map(t => ({...t}));
if (!bounds.some(t => t.enabled)) bounds[bounds.length - 1].enabled = true;
bounds.sort((a, b) => a.seconds - b.seconds);
const modes: SegmentMode[] = ['smart', 'gentle', 'strict10', 'strict8'];
const pastes: PasteMode[] = ['smart', 'excel', 'merge', 'blank', 'line'];
return {
charsPerSecond: num(r.charsPerSecond, DEFAULT_SETTINGS.charsPerSecond, 8, 25),
tierSeconds: bounds.filter(t => t.enabled).map(t => t.seconds),
tierBounds: bounds,
segmentMode: modes.includes(r.segmentMode as SegmentMode)? r.segmentMode as SegmentMode: 'smart',
wholeSentenceFirst: bool(r.wholeSentenceFirst, true),
naturalBreakLong: bool(r.naturalBreakLong, true),
protectStructure: bool(r.protectStructure, true),
autoProcess: bool(r.autoProcess, true),
srtLineChars: Math.round(num(r.srtLineChars, DEFAULT_SETTINGS.srtLineChars, 10, 60)),
cleanPunctuation: bool(r.cleanPunctuation, DEFAULT_SETTINGS.cleanPunctuation),
midPunctChars: str(r.midPunctChars, DEFAULT_SETTINGS.midPunctChars, 40),
removeEmoji: bool(r.removeEmoji, true),
collapseSpaces: bool(r.collapseSpaces, true),
mergePeriods: bool(r.mergePeriods, true),
decorativeNumbers: bool(r.decorativeNumbers, true),
markdownClean: bool(r.markdownClean, true),
numbersToWords: bool(r.numbersToWords, DEFAULT_SETTINGS.numbersToWords),
scripture: bool(r.scripture, DEFAULT_SETTINGS.scripture),
protectedPhrases: Array.isArray(r.protectedPhrases)? r.protectedPhrases.filter((v): v is string => typeof v === 'string' && v.length <= 80).slice(0, 100): [],
assetMode: r.assetMode === '素材' || r.assetMode === '帧'? r.assetMode: 'auto',
imageCount: Math.round(num(r.imageCount, 1, 1, 4)),
firstFrame: str(r.firstFrame, '01', 16), lastFrame: str(r.lastFrame, '', 16),
closedEyes: r.closedEyes === true,
voiceLock: str(r.voiceLock, ''), speaker: str(r.speaker, DEFAULT_SETTINGS.speaker, 200),
pasteMode: pastes.includes(r.pasteMode as PasteMode)? r.pasteMode as PasteMode: 'smart',
startNumber: Math.round(num(r.startNumber, 1, 1, 999999)),
};
}

export interface Segment {
index: number; shot: string; text: string; chars: number; words: number;
seconds: number; estSeconds: number; srtLines: string[];
start: number; end: number; prompt: string; asset: '素材' | '帧'; manual?: boolean;
}

export const ENCLITICS = new Set(['na','pa','ba','nga','raw','daw','po','ho','naman','din','rin','lang','lamang','pala','yata','muna','ulit','talaga','sana','kasi','eh','ano']);
export const BAD_END = new Set(['ang','ng','sa','mga','ni','si','kina','kay','at','o','ngunit','subalit','dahil','sapagkat','upang','para','kung','kapag','nang','habang','ay','na','mula','hanggang','tungkol','ayon','bilang','laban','tungo','patungo','kaya','samakatuwid','gayunman','bagaman','kahit','bago','pagkatapos','noong','tuwing','saka','tsaka','pati','maging','man','the','a','an','of','to','in','on','and','or','but','for','with','that','this','is','are','was','were','will','would','can','could','should','my','your','his','her','their','our']);
export const BUILTIN_PROTECTED = ['Espiritu Santo','Panginoong Jesus','Panginoong Hesus','Salita ng Diyos','Mahal na Ina','Inang Maria','Birheng Maria','Amang Diyos','Anak ng Diyos','Kaharian ng Diyos','Kaharian ng Langit','Buhay na Walang Hanggan','Mabuting Balita','Banal na Espiritu','Panginoon naming Diyos','Holy Spirit','Word of God','Kingdom of God'];
const PROPER = new Set(['diyos','panginoon','jesus','hesus','kristo','espiritu','santo','maria','amen','biblia','ama','anak','ina','birhen','god','lord','christ','holy','spirit','father','bible','i','pilipinas','filipino','tagalog']);

const ONES = ['sero','isa','dalawa','tatlo','apat','lima','anim','pito','walo','siyam'];
const TEENS = ['sampu','labing-isa','labindalawa','labintatlo','labing-apat','labinlima','labing-anim','labimpito','labingwalo','labinsiyam'];
const TENS = ['','sampu','dalawampu','tatlumpu','apatnapu','limampu','animnapu','pitumpu','walumpu','siyamnapu'];
export function tagalogNumber(n: number): string {
if (!Number.isInteger(n) || n < 0 || n > 999999) return String(n);
if (n < 10) return ONES[n];
if (n < 20) return TEENS[n - 10];
if (n < 100) { const t = Math.floor(n / 10), r = n % 10; return TENS[t] + (r? "'t " + ONES[r]: '');}
if (n < 1000) { const h = Math.floor(n / 100), r = n % 100; const head = h === 1? 'isang daan': ONES[h] + 'ng daan'; return head + (r? ' at ' + tagalogNumber(r): '');}
const th = Math.floor(n / 1000), r = n % 1000;
const head = th === 1? 'isang libo': tagalogNumber(th) + 'ng libo';
return head + (r? ' at ' + tagalogNumber(r): '');
}

const stripWord = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

// 装饰数字还原：①-⑳、⓪、1️⃣ 键帽、□3、[4]、（5）→ 纯数字
export function restoreDecorativeNumbers(t: string): string {
let out = t.replace(/([0-9])\uFE0F?\u20E3/g, '$1');
out = out.replace(/[\u2460-\u2473]/g, ch => String(ch.codePointAt(0)! - 0x2460 + 1));
out = out.replace(/\u24EA/g, '0');
out = out.replace(/[\u2776-\u277E]/g, ch => String(ch.codePointAt(0)! - 0x2776 + 1));
out = out.replace(/[□■]\s*(\d{1,3})\b/g, '$1');
  out = out.replace(/[\[【(（]\s*(\d{1,3})\s*[\]】)）]/g, '$1');
return out;
}

export function cleanText(raw: string, s: Settings): string {
let t = String(raw || '').normalize('NFC');
if (s.decorativeNumbers) t = restoreDecorativeNumbers(t);
if (s.markdownClean) {
t = t.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|$)/g, '$1$2')
.replace(/`([^`]*)`/g, '$1').replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s*>\s?/gm, '');
}
if (s.removeEmoji) t = t.replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, ' ');
t = t.replace(/[，。？！；：、]/g, m => ({ '，': ',', '。': '.', '？': '?', '！': '!', '；': ';', '：': ':', '、': ','}[m] || m));
t = t.replace(/[“”«»"]/g, ' ').replace(/[()（）\[\]<>*#/\\|]/g, ' ');
t = t.replace(/^\s*(?:\d+[.)、]|[-•·])\s*/gm, ' ');
if (s.scripture) {
t = t.replace(/\b(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\b/g, (_m, a, b, c) =>
`kabanata ${s.numbersToWords? tagalogNumber(+a): a}, talata ${s.numbersToWords? tagalogNumber(+b): b}` + (c? ` hanggang ${s.numbersToWords? tagalogNumber(+c): c}`: ''));
}
if (s.numbersToWords) {
t = t.replace(/(\d+(?:\.\d+)?)\s*%/g, (_m, v) => `${numWords(v)} porsiyento`);
t = t.replace(/\b\d+(?:\.\d+)?\b/g, v => numWords(v));
}
if (s.mergePeriods) t = t.replace(/\.{2,}/g, '.').replace(/([.!?])\1+/g, '$1');
if (s.collapseSpaces) t = t.replace(/\s+/g, ' ').trim();
else t = t.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
if (s.cleanPunctuation && s.midPunctChars) {
const esc = [...s.midPunctChars].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
if (esc) t = t.replace(new RegExp(`([^\\s])\\s*[${esc}]\\s*`, 'g'), '$1, ');
}
t = t.replace(/(^|[.!?]\s+)([a-zà-ÿ])/g, (_m, p, c) => p + c.toUpperCase());
t = t.replace(/,\s+([A-ZÀ-Þ][a-zà-ÿ]*)/g, (m, w) => PROPER.has(w.toLowerCase())? m: ', ' + w[0].toLowerCase() + w.slice(1));
return t;
}
function numWords(v: string): string {
if (v.includes('.')) { const [a, b] = v.split('.'); return tagalogNumber(+a) + ' punto ' + b.split('').map(d => ONES[+d]).join(' ');}
return tagalogNumber(parseInt(v, 10));
}

function lockPhrases(t: string, phrases: string[]): string {
let out = t;
const all = [...phrases,...BUILTIN_PROTECTED].filter(Boolean).sort((a, b) => b.length - a.length);
for (const p of all) {
const re = new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi');
out = out.replace(re, m => m.replace(/\s+/g, '\u2060'));
}
return out;
}
const unlock = (t: string) => t.replace(/\u2060/g, ' ');

interface Tok { w: string; len: number; endPunct: string}
function tokenize(t: string): Tok[] {
return t.split(/\s+/).filter(Boolean).map(w => ({ w, len: unlock(w).length, endPunct: /[.!?]$/.test(w)? w.slice(-1): /,$/.test(w)? ',': ''}));
}
function makeSegLen(toks: Tok[]) { const pre = [0]; for (const t of toks) pre.push(pre[pre.length - 1] + t.len);
return (i: number, j: number) => pre[j] - pre[i] + (j - i - 1);}

function boundaryCost(toks: Tok[], j: number, s: Settings): number {
if (j <= 0 || j >= toks.length) return 0;
let c = 0;
const prev = stripWord(unlock(toks[j - 1].w)), next = stripWord(unlock(toks[j].w));
if (s.protectStructure) {
if (BAD_END.has(prev)) c += 100000;
if (ENCLITICS.has(next)) c += 100000;
}
const sentenceBonus = s.wholeSentenceFirst? (s.segmentMode === 'gentle'? 1600: 400): 60;
if (toks[j - 1].endPunct === '.' || toks[j - 1].endPunct === '?' || toks[j - 1].endPunct === '!') c -= sentenceBonus;
else if (toks[j - 1].endPunct === ',') c -= s.naturalBreakLong? 120: 10;
return c;
}

export function modeMaxChars(s: Settings): number {
const enabled = s.tierBounds.filter(t => t.enabled);
const pool = enabled.length? enabled: s.tierBounds;
if (s.segmentMode === 'strict8' || s.segmentMode === 'strict10') {
const want = s.segmentMode === 'strict8'? 8: 10;
const hit = pool.find(t => t.seconds === want) || [...pool].sort((a, b) => Math.abs(a.seconds - want) - Math.abs(b.seconds - want))[0];
return Math.max(20, hit.maxChars);
}
return Math.max(20, Math.max(...pool.map(t => t.maxChars)));
}

export function assignTier(chars: number, s: Settings): number {
const pool = s.tierBounds.filter(t => t.enabled).sort((a, b) => a.seconds - b.seconds);
const tiers = pool.length? pool: [...s.tierBounds].sort((a, b) => a.seconds - b.seconds);
const inRange = tiers.find(t => chars >= t.minChars && chars <= t.maxChars);
if (inRange) return inRange.seconds;
const cover = tiers.find(t => chars <= t.maxChars);
if (cover) return cover.seconds;
return tiers[tiers.length - 1].seconds;
}

export function decideAsset(s: Settings, override?: 'auto' | '素材' | '帧'): '素材' | '帧' {
if (s.imageCount >= 3 || s.closedEyes) return '素材';
if (override && override!== 'auto') return override;
if (s.lastFrame) return '帧';
return s.assetMode === 'auto'? '素材': s.assetMode;
}

// 由台词文本数组重建分段（自动分段与手动微调共用，保证时长/SRT/提示词同步）
export function buildSegmentsFromTexts(texts: string[], s: Settings, shotPrefix = 1, assetOverride?: 'auto' | '素材' | '帧', manual = false): Segment[] {
const asset = decideAsset(s, assetOverride);
const clean = texts.map(t => t.trim()).filter(Boolean);
let clock = 0;
return clean.map((rawText, idx) => {
let text = rawText.replace(/\s+/g, ' ');
if (s.cleanPunctuation && idx < clean.length - 1) text = text.replace(/([.!?])\s*$/, ',').replace(/,$/, '.');
if (!/[.!?]$/.test(text)) text += '.';
text = text[0].toUpperCase() + text.slice(1);
const chars = text.length;
const est = chars / s.charsPerSecond;
const seconds = assignTier(chars, s);
const seg: Segment = {
index: idx, shot: `${shotPrefix}-${idx + 1}`, text, chars,
words: text.split(/\s+/).length, seconds, estSeconds: Math.round(est * 10) / 10,
srtLines: breakSrtLines(text, s.srtLineChars, s.protectStructure), start: clock, end: clock + seconds,
prompt: '', asset, manual,
};
clock += seconds;
seg.prompt = makePrompt(seg, s);
return seg;
});
}

export function segmentText(raw: string, s: Settings, shotPrefix = 1, assetOverride?: 'auto' | '素材' | '帧'): Segment[] {
const cleaned = cleanText(raw, s);
if (!cleaned) return [];
const locked = s.protectStructure? lockPhrases(cleaned, s.protectedPhrases): cleaned;
const toks = tokenize(locked);
const maxChars = modeMaxChars(s);
const segLenP = makeSegLen(toks);
const total = segLenP(0, toks.length);
const divisor = s.segmentMode === 'gentle'? maxChars * 0.82: maxChars;
const nSeg = Math.max(1, Math.ceil(total / divisor));
const target = total / nSeg;
const N = toks.length, INF = Infinity;
const bCost = Array.from({ length: N + 1}, (_, j) => boundaryCost(toks, j, s));
const dp: number[][] = Array.from({ length: nSeg + 1}, () => Array(N + 1).fill(INF));
const par: number[][] = Array.from({ length: nSeg + 1}, () => Array(N + 1).fill(-1));
dp[0][0] = 0;
for (let k = 1; k <= nSeg; k++) {
for (let j = k; j <= N; j++) {
for (let i = j - 1; i >= k - 1; i--) {
const len = segLenP(i, j);
if (len > maxChars && j - i > 1) break;
if (dp[k - 1][i] === INF) continue;
if (k === nSeg && j!== N) continue;
if (k < nSeg && j === N) continue;
const cost = dp[k - 1][i] + Math.pow(len - target, 2) + (k < nSeg? bCost[j]: 0);
if (cost < dp[k][j]) { dp[k][j] = cost; par[k][j] = i;}
}
}
}
const cuts: [number, number][] = [];
if (dp[nSeg][N] === INF) {
let i = 0;
while (i < N) { let bestJ = Math.min(N, i + 1), bestC = Infinity;
for (let j = i + 1; j <= N; j++) { const len = segLenP(i, j); if (len > maxChars && j - i > 1) break;
const c = Math.pow(len - target, 2) + (j < N? bCost[j]: 0); if (c < bestC) { bestC = c; bestJ = j;}}
cuts.push([i, bestJ]); i = bestJ;}}
else { let j = N; for (let k = nSeg; k >= 1; k--) { const i = par[k][j]; cuts.unshift([i, j]); j = i;}}
const texts = cuts.map(([i, j]) => unlock(toks.slice(i, j).map(x => x.w).join(' ')));
return buildSegmentsFromTexts(texts, s, shotPrefix, assetOverride, false);
}

// 划词跨段移动：把 fromIdx 段中选中的文字移到相邻段开头/结尾，空段自动删除
export type MoveTarget = 'prev-end' | 'prev-start' | 'next-start' | 'next-end';
export function moveSelection(texts: string[], fromIdx: number, selected: string, target: MoveTarget): string[] | null {
const sel = selected.trim();
if (!sel || fromIdx < 0 || fromIdx >= texts.length) return null;
const toIdx = target.startsWith('prev')? fromIdx - 1: fromIdx + 1;
if (toIdx < 0 || toIdx >= texts.length) return null;
const src = texts[fromIdx];
const at = src.indexOf(sel);
if (at < 0) return null;
const rest = (src.slice(0, at) + ' ' + src.slice(at + sel.length)).replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
const cleanSel = sel.replace(/^[,.!?]\s*/, '').replace(/\s+/g, ' ');
const dst = texts[toIdx].trim();
const joined = target.endsWith('start')
? cleanSel.replace(/[.!?]+$/, '') + (dst? ', ' + dst[0].toLowerCase() + dst.slice(1): '.')
: dst.replace(/[.!?]+$/, '') + ', ' + cleanSel[0].toLowerCase() + cleanSel.slice(1);
const out = [...texts];
out[fromIdx] = rest;
out[toIdx] = joined;
return out.filter(t => t.replace(/[.!?,\s]/g, '').length > 0);
}

export function breakSrtLines(text: string, maxChars: number, protect = true): string[] {
const words = text.split(/\s+/).filter(Boolean);
if (text.length <= maxChars) return [text];
let best = -1, bestCost = Infinity;
for (let i = 1; i < words.length; i++) {
const l1 = words.slice(0, i).join(' '), l2 = words.slice(i).join(' ');
if (l1.length > maxChars || l2.length > maxChars) continue;
let cost = Math.pow(l1.length - l2.length, 2);
if (protect) {
if (ENCLITICS.has(stripWord(words[i]))) cost += 100000;
if (BAD_END.has(stripWord(words[i - 1]))) cost += 100000;
}
if (/,$/.test(words[i - 1])) cost -= 200;
if (cost < bestCost) { bestCost = cost; best = i;}
}
if (best < 0) {
const lines: string[] = []; let cur = '';
for (const w of words) { if (cur && (cur + ' ' + w).length > maxChars) { lines.push(cur); cur = w;} else cur = cur? cur + ' ' + w: w;}
if (cur) lines.push(cur);
return lines;
}
return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}

const SHOTS = ['中景平视缓慢推近','45°斜侧中近景平推','近景长焦稳拍','中全景横向滑轨','55°斜侧中景横移','胸像中近景呼吸感慢推','近景微俯凝视','中景后拉舒展','65°侧面近景滑移','中近景弧线环绕','低角度中景慢摇','近景超慢速推向特写'];
export function makePrompt(seg: Segment, s: Settings): string {
const shot = s.closedEyes? '45°～75°侧面中近景（闭眼绝不正对镜头）': SHOTS[seg.index % SHOTS.length];
const line1 = `保持参考图人物五官、发型与服装不变，${shot}，${s.speaker}用菲律宾语（Tagalog/Taglish）自然宣讲，口型与台词精准同步：`;
const line3 = `一镜到底顺滑运镜，不跳帧、无转场；真实现场收音，仅保留清晰人声与自然空间混响，无背景音乐；画面严禁出现文字、字幕、水印或UI图标。` +
(s.voiceLock? `${s.voiceLock}`: '');
return [line1, seg.text, line3].join('\n');
}

const ts = (sec: number) => {
const ms = Math.round(sec * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), x = Math.floor(ms % 60000 / 1000), r = ms % 1000;
const p = (v: number, l = 2) => String(v).padStart(l, '0');
return `${p(h)}:${p(m)}:${p(x)},${p(r, 3)}`;
};
export function makeSrt(segs: Segment[]): string {
return segs.map((g, i) => `${i + 1}\n${ts(g.start)} --> ${ts(g.end)}\n${g.srtLines.join('\n')}`).join('\n\n') + '\n';
}
export function exportJson(segs: Segment[], s: Settings): string {
return JSON.stringify({ type: 'FLOW_OMNI_TEXT_V1', rows: segs.map(g => ({
firstFrame: s.firstFrame, lastFrame: g.asset === '帧'? s.lastFrame: '', shot: g.shot,
prompt: g.prompt, asset: g.asset, seconds: g.seconds,
}))}, null, 2);
}
const formulaCell = (v: string) => /^[=+\-@|%]/.test(v)? "'" + v: v;
export function exportTsv(segs: Segment[], s: Settings): string {
return segs.map(g => [formulaCell(s.firstFrame), formulaCell(g.asset === '帧'? s.lastFrame: ''), formulaCell(g.shot),
'"' + g.prompt.replace(/"/g, '""') + '"', g.asset, g.seconds].join('\t')).join('\n') + '\n';
}

// ---- 批量回填闭环 ----
export interface ArticleGroup { title: string; original: string; cleaned: string; segs: Segment[]; taskNo: number}
const tsvCell = (v: string) => /[\t\n"]/.test(v)? '"' + v.replace(/"/g, '""') + '"': formulaCell(v);
export function breakColumn(groups: ArticleGroup[]): string {
return groups.map(g => tsvCell(g.segs.map(x => x.text).join('\n'))).join('\n');
}
export function srtColumn(groups: ArticleGroup[]): string {
return groups.map(g => tsvCell(g.segs.map(x => x.srtLines.join('\n')).join('\n\n'))).join('\n');
}
export function countColumn(groups: ArticleGroup[]): string {
return groups.map(g => String(g.segs.length)).join('\n');
}
export function sixColumnTable(groups: ArticleGroup[]): string {
const rows: string[] = [];
for (const g of groups) for (const seg of g.segs) {
rows.push([String(g.taskNo), '', formulaCell(seg.shot), tsvCell(seg.prompt), seg.asset, String(seg.seconds)].join('\t'));
}
return rows.join('\n') + '\n';
}

// ---- 表格粘贴解析（带内部换行的引号单元格、外层引号、转义双引号）----
export interface ScriptRow { title: string; text: string}
export function parseDelimited(input: string, delim: string): string[][] {
const rows: string[][] = []; let row: string[] = [], cur = '', q = false;
const src = String(input || '').replace(/\r\n?/g, '\n');
for (let i = 0; i < src.length; i++) {
const c = src[i];
if (q) {
if (c === '"' && src[i + 1] === '"') { cur += '"'; i++;}
else if (c === '"') q = false;
else cur += c;
} else if (c === '"' && cur === '') q = true;
else if (c === delim) { row.push(cur); cur = '';}
else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = '';}
else cur += c;
}
row.push(cur); rows.push(row);
return rows.filter(r => r.some(c => c.trim()));
}
function rowsToScripts(rows: string[][]): ScriptRow[] {
if (!rows.length) return [];
const header = /^(title|标题|文案|script|text|序号|编号)\s*[:：]?\s*$/i.test((rows[0][0] || '').trim()) && rows.length > 1;
return (header? rows.slice(1): rows).map((cols, i) => {
if (cols.length === 1) return { title: `文案${i + 1}`, text: cols[0].trim()};
const textCol = cols.reduce((bi, c, ci) => c.length > cols[bi].length? ci: bi, 0);
return { title: (textCol === 0? `文案${i + 1}`: cols[0].trim()) || `文案${i + 1}`, text: cols[textCol].trim()};
}).filter(r => r.text);
}
export function parseTable(input: string, mode: PasteMode = 'excel'): ScriptRow[] {
const src = String(input || '').replace(/\r\n?/g, '\n');
if (!src.trim()) return [];
if (mode === 'merge') return [{ title: '文案1', text: src.trim()}];
if (mode === 'blank') return src.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map((text, i) => ({ title: `文案${i + 1}`, text}));
if (mode === 'line') return src.split('\n').map(l => l.trim()).filter(Boolean).map((text, i) => ({ title: `文案${i + 1}`, text}));
const delim = src.split('\n')[0].includes('\t')? '\t': ',';
const rows = parseDelimited(src, delim);
if (mode === 'excel') return rowsToScripts(rows);
// smart：多列→表格多行；单列多行时判断单篇多行 vs 多篇各一行
if (rows.some(r => r.length > 1)) return rowsToScripts(rows);
const lines = rows.map(r => r[0].trim()).filter(Boolean);
if (lines.length <= 1) return lines.map((text, i) => ({ title: `文案${i + 1}`, text}));
const looksLikeScripts = lines.every(l => l.length >= 80 && /[.!?。！？]$/.test(l));
if (looksLikeScripts) return lines.map((text, i) => ({ title: `文案${i + 1}`, text}));
return [{ title: '文案1', text: lines.join('\n')}];
}
