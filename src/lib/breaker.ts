// 菲律宾语（Tagalog / Taglish / 菲律宾英语）文案清洗、智能分段、SRT 断行与提示词生成。
// 全部本地纯函数，零联网。规则自研：enclitic 小词不单独起行、虚词不收尾、专名/固定短语保护、DP 均衡分段。

export interface Settings {
charsPerSecond: number; // 语速估算（字符/秒，含空格）
tierSeconds: number[]; // 时长档，如 [6,8,10]
srtLineChars: number; // SRT 每行字符上限
cleanPunctuation: boolean; // 句中标点清零（转逗号）
numbersToWords: boolean; // 阿拉伯数字转菲律宾语单词
scripture: boolean; // 经文 3:16 转 kabanata/talata
protectedPhrases: string[]; // 不可拆短语（用户可加）
assetMode: 'auto' | '素材' | '帧';
imageCount: number; // 参考图数量 1-4
firstFrame: string; // 首帧编号
lastFrame: string; // 尾帧编号（空=无）
closedEyes: boolean; // 参考图闭眼（强制素材+侧面）
voiceLock: string; // 固定声音身份文本（可空）
speaker: string; // 讲者描述
}

export const DEFAULT_SETTINGS: Settings = {
charsPerSecond: 15,
tierSeconds: [6, 8, 10],
srtLineChars: 42,
cleanPunctuation: true,
numbersToWords: true,
scripture: true,
protectedPhrases: [],
assetMode: 'auto',
imageCount: 1,
firstFrame: '01',
lastFrame: '',
closedEyes: false,
voiceLock: '',
speaker: '画面前景讲者本人',
};


// localStorage 设置不可信：逐字段校验钳制，防损坏/篡改值导致崩溃或异常分段。
export function sanitizeSettings(raw: unknown): Settings {
const r = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {};
const num = (v: unknown, d: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const str = (v: unknown, d: string, max = 2000) => typeof v === 'string' ? v.slice(0, max) : d;
const tiers = Array.isArray(r.tierSeconds) ? r.tierSeconds.filter((v): v is number => typeof v === 'number' && v > 0 && v <= 120).slice(0, 8) : [];
return {
charsPerSecond: num(r.charsPerSecond, DEFAULT_SETTINGS.charsPerSecond, 8, 25),
tierSeconds: tiers.length ? tiers : [...DEFAULT_SETTINGS.tierSeconds],
srtLineChars: num(r.srtLineChars, DEFAULT_SETTINGS.srtLineChars, 20, 60),
cleanPunctuation: typeof r.cleanPunctuation === 'boolean' ? r.cleanPunctuation : DEFAULT_SETTINGS.cleanPunctuation,
numbersToWords: typeof r.numbersToWords === 'boolean' ? r.numbersToWords : DEFAULT_SETTINGS.numbersToWords,
scripture: typeof r.scripture === 'boolean' ? r.scripture : DEFAULT_SETTINGS.scripture,
protectedPhrases: Array.isArray(r.protectedPhrases) ? r.protectedPhrases.filter((v): v is string => typeof v === 'string' && v.length <= 80).slice(0, 100) : [],
assetMode: r.assetMode === '素材' || r.assetMode === '帧' ? r.assetMode : 'auto',
imageCount: Math.round(num(r.imageCount, 1, 1, 4)),
firstFrame: str(r.firstFrame, '01', 16), lastFrame: str(r.lastFrame, '', 16),
closedEyes: r.closedEyes === true,
voiceLock: str(r.voiceLock, ''), speaker: str(r.speaker, DEFAULT_SETTINGS.speaker, 200),
};
}

export interface Segment {
index: number;
shot: string; // 1-1, 1-2...
text: string; // 清洗后单行台词
chars: number;
words: number;
seconds: number; // 分配时长档
estSeconds: number; // 按语速估算
srtLines: string[]; // 1-2 行
start: number; // SRT 起始秒
end: number;
prompt: string; // 三行提示词
asset: '素材' | '帧';
}

// enclitic 小词：依附前词，严禁单独起段/起行
export const ENCLITICS = new Set(['na','pa','ba','nga','raw','daw','po','ho','naman','din','rin','lang','lamang','pala','yata','muna','ulit','talaga','sana','kasi','eh','ano']);
// 虚词/连词/介词：严禁段尾/行尾停在此类词
export const BAD_END = new Set(['ang','ng','sa','mga','ni','si','kina','kay','at','o','ngunit','subalit','dahil','sapagkat','upang','para','kung','kapag','nang','habang','ay','na','ngunit','mula','hanggang','tungkol','ayon','bilang','laban','laban','tungo','patungo','dahil','kaya','samakatuwid','gayunman','bagaman','kahit','bago','pagkatapos','noong','tuwing','saka','tsaka','pati','maging','ni','man','the','a','an','of','to','in','on','and','or','but','for','with','that','this','is','are','was','were','will','would','can','could','should','my','your','his','her','their','our']);
// 固定短语/圣名锁（不可跨段拆）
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

export function cleanText(raw: string, s: Settings): string {
let t = String(raw || '').normalize('NFC');
t = t.replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, ' ');
t = t.replace(/[，。？！；：、]/g, m => ({'，':',','。':'.','？':'?','！':'!','；':';','：':':','、':','}[m] || m));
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
t = t.replace(/\s+/g, ' ').trim();
// 分句后逐句处理句中标点与大小写，最后合并为单行（句间转逗号由分段决定，这里保留句号供 DP 找边界）
if (s.cleanPunctuation) {
t = t.replace(/([^\s])\s*[;:…—–]\s*/g, '$1, ');
}
// 句首大写、逗号后普通词小写（专名除外）
t = t.replace(/(^|[.!?]\s+)([a-zà-ÿ])/g, (_m, p, c) => p + c.toUpperCase());
t = t.replace(/,\s+([A-ZÀ-Þ][a-zà-ÿ]*)/g, (m, w) => PROPER.has(w.toLowerCase())? m: ', ' + w[0].toLowerCase() + w.slice(1));
return t;
}
function numWords(v: string): string {
if (v.includes('.')) { const [a, b] = v.split('.'); return tagalogNumber(+a) + ' punto ' + b.split('').map(d => ONES[+d]).join(' ');}
return tagalogNumber(parseInt(v, 10));
}

// 把保护短语锁成单 token（词间用 word-joiner）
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
const segLen = (toks: Tok[], i: number, j: number) => toks.slice(i, j).reduce((a, x) => a + x.len, 0) + (j - i - 1);
// 前缀和版 segLen：DP 内层 O(1)，避免超长文案卡死
function makeSegLen(toks: Tok[]) { const pre = [0]; for (const t of toks) pre.push(pre[pre.length - 1] + t.len);
return (i: number, j: number) => pre[j] - pre[i] + (j - i - 1); }

function boundaryCost(toks: Tok[], j: number): number {
if (j <= 0 || j >= toks.length) return 0;
let c = 0;
const prev = stripWord(unlock(toks[j - 1].w)), next = stripWord(unlock(toks[j].w));
if (BAD_END.has(prev)) c += 100000;
if (ENCLITICS.has(next)) c += 100000;
if (toks[j - 1].endPunct === '.' || toks[j - 1].endPunct === '?' || toks[j - 1].endPunct === '!') c -= 400;
else if (toks[j - 1].endPunct === ',') c -= 120;
return c;
}

export function segmentText(raw: string, s: Settings, shotPrefix = 1): Segment[] {
const cleaned = cleanText(raw, s);
if (!cleaned) return [];
const toks = tokenize(lockPhrases(cleaned, s.protectedPhrases));
const tiers = [...s.tierSeconds].sort((a, b) => a - b);
const maxChars = Math.max(20, Math.round(tiers[tiers.length - 1] * s.charsPerSecond));
const segLenP = makeSegLen(toks);
const total = segLenP(0, toks.length);
const nSeg = Math.max(1, Math.ceil(total / maxChars));
const target = total / nSeg;
// DP：恰好 nSeg 段（孤儿短段靠均衡目标自然避免），硬上限 maxChars（单 token 超长除外）
const N = toks.length, INF = Infinity;
const bCost = Array.from({ length: N + 1 }, (_, j) => boundaryCost(toks, j)); // 预计算，避免 DP 内反复正则
const dp: number[][] = Array.from({ length: nSeg + 1}, () => Array(N + 1).fill(INF));
const par: number[][] = Array.from({ length: nSeg + 1}, () => Array(N + 1).fill(-1));
dp[0][0] = 0;
for (let k = 1; k <= nSeg; k++) {
for (let j = k; j <= N; j++) {
for (let i = j - 1; i >= k - 1; i--) {
const len = segLenP(i, j);
if (len > maxChars && j - i > 1) break; // 窗口剪枝：超长文案不再 O(n^3) 卡死
if (dp[k - 1][i] === INF) continue;
if (k === nSeg && j!== N) continue;
if (k < nSeg && j === N) continue;
const cost = dp[k - 1][i] + Math.pow(len - target, 2) + (k < nSeg? bCost[j]: 0);
if (cost < dp[k][j]) { dp[k][j] = cost; par[k][j] = i;}
}
}
}
// 回溯（DP 失败则整段一段）
const cuts: [number, number][] = [];
if (dp[nSeg][N] === INF) { // DP 无可行解（整除边界等）：贪心窗口切分兜底，绝不整段返回
let i = 0;
while (i < N) { let bestJ = Math.min(N, i + 1), bestC = Infinity;
for (let j = i + 1; j <= N; j++) { const len = segLenP(i, j); if (len > maxChars && j - i > 1) break;
const c = Math.pow(len - target, 2) + (j < N ? bCost[j] : 0); if (c < bestC) { bestC = c; bestJ = j; } }
cuts.push([i, bestJ]); i = bestJ; } }
else { let j = N; for (let k = nSeg; k >= 1; k--) { const i = par[k][j]; cuts.unshift([i, j]); j = i;}}

const asset: '素材' | '帧' = s.imageCount >= 3 || s.closedEyes? '素材': s.lastFrame? '帧': s.assetMode === 'auto'? '素材': s.assetMode;
let clock = 0;
return cuts.map(([i, j], idx) => {
let text = unlock(toks.slice(i, j).map(x => x.w).join(' '));
if (s.cleanPunctuation && idx < cuts.length - 1) text = text.replace(/([.!?])\s*$/, ',').replace(/,$/, '.');
if (!/[.!?]$/.test(text)) text += '.';
text = text[0].toUpperCase() + text.slice(1);
const chars = text.length;
const est = chars / s.charsPerSecond;
const seconds = tiers.find(t => est <= t + 0.4)?? tiers[tiers.length - 1];
const seg: Segment = {
index: idx, shot: `${shotPrefix}-${idx + 1}`, text, chars,
words: text.split(/\s+/).length, seconds, estSeconds: Math.round(est * 10) / 10,
srtLines: breakSrtLines(text, s.srtLineChars), start: clock, end: clock + seconds,
prompt: '', asset,
};
clock += seconds;
seg.prompt = makePrompt(seg, s);
return seg;
});
}

export function breakSrtLines(text: string, maxChars: number): string[] {
const words = text.split(/\s+/).filter(Boolean);
if (text.length <= maxChars) return [text];
let best = -1, bestCost = Infinity;
for (let i = 1; i < words.length; i++) {
const l1 = words.slice(0, i).join(' '), l2 = words.slice(i).join(' ');
if (l1.length > maxChars || l2.length > maxChars) continue;
let cost = Math.pow(l1.length - l2.length, 2);
if (ENCLITICS.has(stripWord(words[i]))) cost += 100000;
if (BAD_END.has(stripWord(words[i - 1]))) cost += 100000;
if (/,$/.test(words[i - 1])) cost -= 200;
if (cost < bestCost) { bestCost = cost; best = i;}
}
if (best < 0) { // 无法两行容纳：贪心多行（界面会提示超长）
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
export function exportTsv(segs: Segment[], s: Settings): string {
// 六列无 BOM：首帧 尾帧 分镜片段 "三行提示词" 素材或帧 秒数
const cell = (v: string) => /^[=+\-@|%]/.test(v) ? "'" + v : v; // 防表格公式注入
return segs.map(g => [cell(s.firstFrame), cell(g.asset === '帧'? s.lastFrame: ''), cell(g.shot),
'"' + g.prompt.replace(/"/g, '""') + '"', g.asset, g.seconds].join('\t')).join('\n') + '\n';
}

// Google 表格粘贴 / CSV / TSV 解析：每行一篇（1列=文案，2列=标题+文案，更多列取最长列为文案、首列为标题）
export interface ScriptRow { title: string; text: string}
export function parseTable(input: string): ScriptRow[] {
const lines = String(input || '').replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim());
if (!lines.length) return [];
const delim = lines[0].includes('\t')? '\t': ',';
const rows = lines.map(l => splitCsvLine(l, delim));
const header = /^(title|标题|文案|script|text|序号|编号)/i.test(rows[0][0] || '') && rows.length > 1;
return (header? rows.slice(1): rows).map((cols, i) => {
if (cols.length === 1) return { title: `文案${i + 1}`, text: cols[0].trim()};
const textCol = cols.reduce((bi, c, ci) => c.length > cols[bi].length? ci: bi, 0);
return { title: (textCol === 0? `文案${i + 1}`: cols[0].trim()) || `文案${i + 1}`, text: cols[textCol].trim()};
}).filter(r => r.text);
}
function splitCsvLine(line: string, delim: string): string[] {
if (delim === '\t') return line.split('\t');
const out: string[] = []; let cur = '', q = false;
for (let i = 0; i < line.length; i++) {
const c = line[i];
if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++;} else if (c === '"') q = false; else cur += c;}
else if (c === '"') q = true;
else if (c === ',') { out.push(cur); cur = '';}
else cur += c;
}
out.push(cur);
return out;
}
