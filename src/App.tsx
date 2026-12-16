import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS, Settings, SegmentMode, PasteMode, ArticleGroup, MoveTarget,
  sanitizeSettings, parseTable, segmentText, buildSegmentsFromTexts, moveSelection, cleanText,
  makeSrt, exportJson, exportTsv, breakColumn, srtColumn, countColumn, sixColumnTable,
} from './lib/breaker';
import { Preset, DEFAULT_PRESETS, applyPreset, sanitizePresets, exportPresetsJson, parsePresetsJson, parsePresetPaste, searchPresets, newPresetId } from './lib/presets';
import { buildXlsx } from './lib/xlsx';

const SAMPLE = 'Mahal kong mga kapatid, huwag kayong matakot sapagkat ang Diyos ay kasama ninyo sa bawat araw. Sabi sa Juan 3:16, gayon na lamang ang pag-ibig ng Diyos sa sanlibutan kaya ibinigay niya ang kanyang bugtong na Anak. Kung ikaw ay pagod na pagod na at tila wala nang pag-asa, lumapit ka sa Panginoon nang may pananampalataya. Ang Espiritu Santo ang gagabay sa iyo, magbibigay ng kapayapaan sa iyong puso, at magpapalakas sa iyo sa gitna ng pagsubok. Amen.';
const THEMES = [
  { id: 'dark', name: '深色' }, { id: 'light', name: '浅色' },
  { id: 'teal', name: '青绿' }, { id: 'cream', name: '米黄' },
] as const;
type ThemeId = typeof THEMES[number]['id'];
type AssetChoice = 'auto' | '素材' | '帧';

interface Progress {
  input: string;
  manual: Record<string, string[]>;
  taskNos: Record<string, number>;
  taskAsset: Record<string, AssetChoice>;
  applied: Record<string, string>; // segKey -> presetId
  presets: Preset[];
  theme: ThemeId;
  workspace: 1 | 2;
  autosave: boolean;
}
const DEFAULT_PROGRESS: Progress = {
  input: SAMPLE, manual: {}, taskNos: {}, taskAsset: {}, applied: {},
  presets: DEFAULT_PRESETS, theme: 'dark', workspace: 1, autosave: true,
};
// 进度存档不可信：逐字段校验限量，损坏时回退默认
function sanitizeProgress(raw: unknown): Progress {
  const r = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {};
  const strArrMap = (v: unknown): Record<string, string[]> => {
    if (!v || typeof v !== 'object') return {};
    const out: Record<string, string[]> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 500)) {
      if (Array.isArray(val)) out[k.slice(0, 16)] = val.filter((x): x is string => typeof x === 'string').map(x => x.slice(0, 4000)).slice(0, 200);
    }
    return out;
  };
  const numMap = (v: unknown): Record<string, number> => {
    if (!v || typeof v !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 500)) {
      if (typeof val === 'number' && Number.isFinite(val)) out[k.slice(0, 16)] = Math.min(999999, Math.max(1, Math.round(val)));
    }
    return out;
  };
  const assetMap = (v: unknown): Record<string, AssetChoice> => {
    if (!v || typeof v !== 'object') return {};
    const out: Record<string, AssetChoice> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 500)) {
      if (val === 'auto' || val === '素材' || val === '帧') out[k.slice(0, 16)] = val;
    }
    return out;
  };
  const strMap = (v: unknown): Record<string, string> => {
    if (!v || typeof v !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 2000)) {
      if (typeof val === 'string') out[k.slice(0, 32)] = val.slice(0, 64);
    }
    return out;
  };
  const presets = sanitizePresets(r.presets);
  return {
    input: typeof r.input === 'string' ? r.input.slice(0, 2_000_000) : SAMPLE,
    manual: strArrMap(r.manual), taskNos: numMap(r.taskNos), taskAsset: assetMap(r.taskAsset),
    applied: strMap(r.applied),
    presets: presets.length ? presets : DEFAULT_PRESETS,
    theme: THEMES.some(t => t.id === r.theme) ? r.theme as ThemeId : 'dark',
    workspace: r.workspace === 2 ? 2 : 1,
    autosave: r.autosave !== false,
  };
}

function download(name: string, content: string | Uint8Array, type = 'text/plain;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content as BlobPart], { type }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
const loadJson = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; } };

export default function App() {
  const [s, setS] = useState<Settings>(() => sanitizeSettings(loadJson('fsb-settings')));
  const [prog, setProg] = useState<Progress>(() => sanitizeProgress(loadJson('fsb-progress')));
  const [frozenInput, setFrozenInput] = useState<string | null>(null); // autoProcess 关时冻结
  const [msg, setMsg] = useState('');
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; row: number; seg: number; selected: string } | null>(null);
  const [editSeg, setEditSeg] = useState<{ row: number; seg: number; text: string } | null>(null);
  const [editPreset, setEditPreset] = useState<Preset | null>(null);
  const [presetQuery, setPresetQuery] = useState('');
  const [presetGroup, setPresetGroup] = useState('全部');
  const [presetPaste, setPresetPaste] = useState('');
  const [dragPresetId, setDragPresetId] = useState('');
  const [startText, setStartText] = useState(String(s.startNumber));
  const presetFileRef = useRef<HTMLInputElement>(null);
  const taskFileRef = useRef<HTMLInputElement>(null);

  const set = (patch: Partial<Settings>) => setS(prev => {
    const next = sanitizeSettings({ ...prev, ...patch });
    localStorage.setItem('fsb-settings', JSON.stringify(next));
    return next;
  });
  const patchProg = (patch: Partial<Progress>) => setProg(prev => ({ ...prev, ...patch }));
  // 工作进度自动保存（文案+手动结果+任务编号+预设+主题），可开关
  useEffect(() => {
    if (!prog.autosave) return;
    const t = setTimeout(() => {
      try { localStorage.setItem('fsb-progress', JSON.stringify(prog)); } catch { setMsg('进度保存失败：本地存储空间不足，请导出任务 JSON 备份。'); }
    }, 400);
    return () => clearTimeout(t);
  }, [prog]);
  useEffect(() => { const close = () => setMenu(null); window.addEventListener('click', close); return () => window.removeEventListener('click', close); }, []);

  const effectiveInput = s.autoProcess || frozenInput === null ? prog.input : frozenInput;
  const rows = useMemo(() => parseTable(effectiveInput, s.pasteMode), [effectiveInput, s.pasteMode]);
  const groups: ArticleGroup[] = useMemo(() => rows.map((r, i) => {
    const taskNo = prog.taskNos[String(i)] ?? (s.startNumber + i);
    const manualTexts = prog.manual[String(i)];
    const segs = manualTexts?.length
      ? buildSegmentsFromTexts(manualTexts, s, taskNo, prog.taskAsset[String(i)], true)
      : segmentText(r.text, s, taskNo, prog.taskAsset[String(i)]);
    for (const seg of segs) {
      const preset = prog.presets.find(p => p.id === prog.applied[`${i}-${seg.index}`]);
      if (preset) seg.prompt = applyPreset(preset.template, seg.text);
    }
    return { title: r.title, original: r.text, cleaned: cleanText(r.text, s), segs, taskNo };
  }), [rows, s, prog.manual, prog.taskNos, prog.taskAsset, prog.applied, prog.presets]);
  const all = groups.flatMap(g => g.segs);
  const totalSec = all.reduce((a, g) => a + g.seconds, 0);
  const presetGroups = ['全部', ...Array.from(new Set(prog.presets.map(p => p.group)))];
  const visiblePresets = searchPresets(prog.presets, presetQuery, presetGroup);
  const startValid = /^[1-9]\d*$/.test(startText.trim());

  const toast = (m: string) => setMsg(m);
  const copy = async (label: string, text: string, markKey?: string) => {
    await navigator.clipboard.writeText(text);
    if (markKey) setCopied(prev => new Set(prev).add(markKey));
    toast(`已复制${label}。`);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('文件超过 5MB，已拒绝导入（防界面卡死）。请拆分后重试。'); return; }
    patchProg({ input: await f.text(), manual: {}, applied: {} });
    setFrozenInput(null);
  };
  const setManualTexts = (row: number, texts: string[]) =>
    patchProg({ manual: { ...prog.manual, [String(row)]: texts } });
  const currentTexts = (row: number) => groups[row].segs.map(g => g.text);

  const doMove = (target: MoveTarget) => {
    if (!menu) return;
    const out = moveSelection(currentTexts(menu.row), menu.seg, menu.selected, target);
    if (!out) { toast('移动失败：选中的文字不在该段内，或没有相邻段。'); setMenu(null); return; }
    setManualTexts(menu.row, out);
    setMenu(null);
    toast('已移动，手动结果已保留（改规则不会覆盖）。');
  };
  const saveEditSeg = () => {
    if (!editSeg) return;
    const texts = currentTexts(editSeg.row);
    if (editSeg.text.trim()) texts[editSeg.seg] = editSeg.text.trim();
    else texts.splice(editSeg.seg, 1); // 清空=删段
    setManualTexts(editSeg.row, texts);
    setEditSeg(null);
    toast('分段已更新，时长档/SRT/提示词已同步重算。');
  };
  const applyPresetTo = (presetId: string, row: number, segIdx?: number) => {
    const preset = prog.presets.find(p => p.id === presetId);
    if (!preset) return;
    const applied = { ...prog.applied };
    const targets = segIdx === undefined ? groups[row].segs.map(g => g.index) : [segIdx];
    for (const idx of targets) applied[`${row}-${idx}`] = presetId;
    patchProg({ applied });
    toast(`预设「${preset.name}」已应用到${segIdx === undefined ? `任务 ${groups[row].taskNo} 全部 ${targets.length} 段` : `分镜 ${groups[row].segs[segIdx].shot}`}。`);
  };
  const applyPresetAll = (presetId: string) => {
    const preset = prog.presets.find(p => p.id === presetId);
    if (!preset) return;
    const applied = { ...prog.applied };
    groups.forEach((g, row) => g.segs.forEach(seg => { applied[`${row}-${seg.index}`] = presetId; }));
    patchProg({ applied });
    toast(`预设「${preset.name}」已应用到全部 ${all.length} 段。`);
  };
  const reorderPreset = (targetId: string) => {
    if (!dragPresetId || dragPresetId === targetId) return;
    const list = [...prog.presets];
    const from = list.findIndex(p => p.id === dragPresetId);
    const to = list.findIndex(p => p.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    patchProg({ presets: list });
  };
  const importPresets = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('预设文件超过 5MB，已拒绝。'); return; }
    try {
      const incoming = parsePresetsJson(await f.text());
      patchProg({ presets: [...prog.presets, ...incoming].slice(0, 500) });
      toast(`已导入 ${incoming.length} 个预设。`);
    } catch (e) { toast(`预设导入失败：${e instanceof Error ? e.message : '格式不对'}`); }
  };
  const exportTasks = () => download('断行任务.json', JSON.stringify({
    type: 'filipino_script_tasks', version: 1,
    input: prog.input, manual: prog.manual, taskNos: prog.taskNos,
    taskAsset: prog.taskAsset, applied: prog.applied, startNumber: s.startNumber,
  }, null, 2), 'application/json');
  const importTasks = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('任务文件超过 5MB，已拒绝。'); return; }
    try {
      const data = JSON.parse(await f.text()) as Record<string, unknown>;
      const p = sanitizeProgress({ ...prog, input: data.input, manual: data.manual, taskNos: data.taskNos, taskAsset: data.taskAsset, applied: data.applied });
      patchProg({ input: p.input, manual: p.manual, taskNos: p.taskNos, taskAsset: p.taskAsset, applied: p.applied });
      if (typeof data.startNumber === 'number') { set({ startNumber: data.startNumber }); setStartText(String(Math.max(1, Math.round(data.startNumber)))); }
      setFrozenInput(null);
      toast('任务已导入。');
    } catch { toast('任务导入失败：不是有效的任务 JSON。'); }
  };
  const clearTasks = () => {
    if (!window.confirm('清空所有任务？文案、手动调整、任务编号将清除，预设/分组/规则保留。')) return;
    patchProg({ input: '', manual: {}, taskNos: {}, taskAsset: {}, applied: {} });
    setFrozenInput(null); setCopied(new Set());
    toast('任务已清空，预设与规则保留。');
  };
  const exportExcel = () => {
    const rowsX = [['序号', '标题', '原始文案', '清洗文案', '视频断行', 'SRT断行', '片段数'],
      ...groups.map(g => [String(g.taskNo), g.title, g.original, g.cleaned,
        g.segs.map(x => x.text).join('\n'), g.segs.map(x => x.srtLines.join('\n')).join('\n\n'), String(g.segs.length)])];
    download('断行结果.xlsx', buildXlsx(rowsX), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  const openConfigDir = async () => {
    const bridge = (window as unknown as { fsb?: { openConfigDir: () => Promise<boolean> } }).fsb;
    if (bridge) { await bridge.openConfigDir(); toast('已打开配置目录（进度与规则保存在本机应用数据中）。'); }
    else toast('浏览器预览模式无配置目录；桌面版可打开。进度保存在本机 localStorage。');
  };
  const modalKey = (save: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    if (e.key === 'Escape') { setEditSeg(null); setEditPreset(null); }
  };
  const check = (label: string, key: keyof Settings) => (
    <label className="check"><input type="checkbox" checked={Boolean(s[key])}
      onChange={e => set({ [key]: e.target.checked } as Partial<Settings>)} /> {label}</label>
  );

  return (
    <div className="app" data-theme={prog.theme}>
      <header>
        <div><h1>菲律宾语文案智能断行工具</h1><small>Tagalog / Taglish / 菲律宾英语 · 纯本地零联网 · 不上传任何数据</small></div>
        <div className="headRight">
          <span className="badge">离线版 v0.2.0</span>
          <select value={prog.theme} onChange={e => patchProg({ theme: e.target.value as ThemeId })} aria-label="主题">
            {THEMES.map(t => <option key={t.id} value={t.id}>{t.name}主题</option>)}
          </select>
        </div>
      </header>
      <nav className="tabs">
        <button className={prog.workspace === 1 ? 'tab on' : 'tab'} onClick={() => patchProg({ workspace: 1 })}>
          ① 清洗与断行 <span className="count">{rows.length} 篇 · {all.length} 段</span>
        </button>
        <button className={prog.workspace === 2 ? 'tab on' : 'tab'} onClick={() => patchProg({ workspace: 2 })}>
          ② 提示词预设与导出 <span className="count">{prog.presets.length} 预设 · 约 {totalSec} 秒</span>
        </button>
        <label className="check autosave"><input type="checkbox" checked={prog.autosave}
          onChange={e => patchProg({ autosave: e.target.checked })} /> 自动保存工作进度</label>
      </nav>
      {msg && <div className="toast" role="status">{msg}<button className="mini alt" onClick={() => setMsg('')}>×</button></div>}

      {prog.workspace === 1 && (
        <main>
          <section>
            <details className="card guide">
              <summary>新手 3 步上手（点开看）</summary>
              <ol>
                <li>在 Google 表格选中文案单元格 Ctrl+C，回来粘贴到下面输入框（或导入 CSV/TSV/TXT）。</li>
                <li>看分段结果：双击某段可改词，划选文字后右键可移到上/下一段；手动结果改规则不会被覆盖。</li>
                <li>到「② 提示词预设与导出」选预设，复制 JSON 粘贴进火狐多账户管理器，或复制断行列/SRT 列回填表格。</li>
              </ol>
            </details>
            <div className="card">
              <h3>粘贴文案（Google 表格直接复制粘贴，或导入 CSV/TSV/TXT）</h3>
              <div className="row">
                <div><label>粘贴拆分方式</label>
                  <select value={s.pasteMode} onChange={e => set({ pasteMode: e.target.value as PasteMode })}>
                    <option value="smart">智能识别（单篇多行 / 表格多行）</option>
                    <option value="excel">Excel 多行（每行一篇，支持带换行单元格）</option>
                    <option value="merge">整篇合并（一篇）</option>
                    <option value="blank">按空行拆分</option>
                    <option value="line">按每行拆分</option>
                  </select></div>
                <div><label>任务起始编号（必填，自动递增）</label>
                  <input value={startText} inputMode="numeric" className={startValid ? '' : 'invalid'}
                    onChange={e => { setStartText(e.target.value); if (/^[1-9]\d*$/.test(e.target.value.trim())) set({ startNumber: parseInt(e.target.value, 10) }); }} />
                  {!startValid && <span className="err">起始编号必须是正整数</span>}</div>
              </div>
              <textarea value={prog.input} onChange={e => patchProg({ input: e.target.value })}
                placeholder="Mahal kong mga kapatid, huwag kayong matakot..." />
              <input type="file" accept=".csv,.tsv,.txt" onChange={e => onFile(e.target.files?.[0])} />
              <button className="alt" onClick={() => { patchProg({ input: SAMPLE, manual: {}, applied: {} }); setFrozenInput(null); }}>载入菲律宾语样例</button>
              {!s.autoProcess && <button onClick={() => { setFrozenInput(prog.input); toast('已按当前文案与规则重新处理。'); }}>重新处理</button>}
              <span className="muted">共 {rows.length} 篇 → {all.length} 段 · 总时长约 {totalSec} 秒{!s.autoProcess && frozenInput !== null && frozenInput !== prog.input ? '（文案已改，点「重新处理」生效）' : ''}</span>
            </div>

            <div className="card">
              <h3>批量回填（复制回表格对应列）</h3>
              <button onClick={() => copy('视频断行列', breakColumn(groups), 'col-break')}>复制视频断行列</button>
              <button onClick={() => copy('SRT 断行列', srtColumn(groups), 'col-srt')}>复制 SRT 断行列</button>
              <button onClick={() => copy('片段数列', countColumn(groups), 'col-count')}>复制片段数列</button>
              <button className="alt" onClick={exportExcel}>导出 Excel .xlsx</button>
              <button className="alt" onClick={() => setCollapsed(collapsed.size === groups.length ? new Set() : new Set(groups.map((_, i) => i)))}>
                {collapsed.size === groups.length && groups.length ? '全部展开' : '折叠列表'}
              </button>
              <p className="muted">每篇一格、格内换行，粘贴到表格一列即可逐行对齐。复制过的行会变绿标记。</p>
            </div>

            {groups.map((g, row) => (
              <div className={`card ${copied.has(`row-${row}`) ? 'done' : ''}`} key={row}
                onDragOver={e => { if (dragPresetId) e.preventDefault(); }}
                onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('text/preset-id') || dragPresetId; if (id) applyPresetTo(id, row); }}>
                <h3>
                  <button className="mini alt" onClick={() => setCollapsed(prev => { const n = new Set(prev); if (n.has(row)) n.delete(row); else n.add(row); return n; })}>
                    {collapsed.has(row) ? '展开' : '折叠'}
                  </button>
                  任务 <input className="taskNo" type="number" min={1} value={g.taskNo}
                    onChange={e => patchProg({ taskNos: { ...prog.taskNos, [String(row)]: Math.max(1, parseInt(e.target.value) || 1) } })} />
                  {g.title}（{g.segs.length} 段）{prog.manual[String(row)]?.length ? ' · 手动' : ''}
                  <select className="inlineSel" value={prog.taskAsset[String(row)] ?? 'auto'}
                    onChange={e => patchProg({ taskAsset: { ...prog.taskAsset, [String(row)]: e.target.value as AssetChoice } })}>
                    <option value="auto">模式：自动</option><option value="素材">素材</option><option value="帧">帧</option>
                  </select>
                  <button className="mini alt" onClick={() => copy(`任务 ${g.taskNo} 断行`, g.segs.map(x => x.text).join('\n'), `row-${row}`)}>复制本篇断行</button>
                </h3>
                {!collapsed.has(row) && (
                  <table><thead><tr><th>分镜</th><th>原始文案</th><th>清洗文案 / 台词（双击编辑，划词右键移动）</th><th>字符/秒数</th><th>SRT 断行</th><th>模式</th></tr></thead>
                    <tbody>{g.segs.map((seg, segIdx) => (
                      <tr key={seg.shot}
                        onDragOver={e => { if (dragPresetId) e.preventDefault(); }}
                        onDrop={e => { e.preventDefault(); e.stopPropagation(); const id = e.dataTransfer.getData('text/preset-id') || dragPresetId; if (id) applyPresetTo(id, row, segIdx); }}>
                        <td>{seg.shot}{prog.applied[`${row}-${segIdx}`] ? <div className="muted">预设</div> : null}</td>
                        <td className="orig">{segIdx === 0 ? g.original : ''}</td>
                        <td className="segText" title="双击编辑；划选文字后右键移动到相邻段"
                          onDoubleClick={() => setEditSeg({ row, seg: segIdx, text: seg.text })}
                          onContextMenu={e => {
                            const selected = window.getSelection()?.toString() || '';
                            if (selected.trim()) { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, row, seg: segIdx, selected }); }
                          }}>{seg.text}</td>
                        <td>{seg.chars} 字<br />{seg.seconds}s（估 {seg.estSeconds}s）</td>
                        <td>{seg.srtLines.map((l, i) => <div key={i} className={l.length > s.srtLineChars ? 'err' : ''}>{l}</div>)}</td>
                        <td>{seg.asset}</td>
                      </tr>
                    ))}</tbody></table>
                )}
              </div>
            ))}
          </section>

          <aside>
            <div className="card">
              <h3>规则设置</h3>
              <div className="row">
                <div><label>语速（字符/秒）</label><input type="number" min={8} max={25} value={s.charsPerSecond} onChange={e => set({ charsPerSecond: +e.target.value || 15 })} /></div>
                <div><label>分段上限模式</label>
                  <select value={s.segmentMode} onChange={e => set({ segmentMode: e.target.value as SegmentMode })}>
                    <option value="smart">智能自然</option>
                    <option value="gentle">温和均衡</option>
                    <option value="strict10">严格 10s</option>
                    <option value="strict8">严格 8s</option>
                  </select></div>
              </div>
              <label>时长档上下限字符（单档可禁用）</label>
              {s.tierBounds.map((t, i) => (
                <div className="tierRow" key={t.seconds}>
                  <label className="check"><input type="checkbox" checked={t.enabled}
                    onChange={e => set({ tierBounds: s.tierBounds.map((x, xi) => xi === i ? { ...x, enabled: e.target.checked } : x) })} /> {t.seconds}s</label>
                  <input type="number" aria-label={`${t.seconds}秒下限`} value={t.minChars}
                    onChange={e => set({ tierBounds: s.tierBounds.map((x, xi) => xi === i ? { ...x, minChars: Math.max(0, +e.target.value || 0) } : x) })} />
                  <span>~</span>
                  <input type="number" aria-label={`${t.seconds}秒上限`} value={t.maxChars}
                    onChange={e => set({ tierBounds: s.tierBounds.map((x, xi) => xi === i ? { ...x, maxChars: Math.max(20, +e.target.value || 20) } : x) })} />
                  <span className="muted">字</span>
                </div>
              ))}
              {check('整句优先', 'wholeSentenceFirst')}
              {check('超长句自然断点', 'naturalBreakLong')}
              {check('保护语言结构（enclitic/虚词/圣名）', 'protectStructure')}
              {check('实时自动处理（关=手动重新处理）', 'autoProcess')}
              <label>SRT 每行字符上限（快捷档）</label>
              <div className="chips">
                {[12, 16, 20, 26, 42].map(v => (
                  <button key={v} className={s.srtLineChars === v ? 'chip on' : 'chip alt'} onClick={() => set({ srtLineChars: v })}>
                    {v === 12 ? '紧凑12' : v === 16 ? '默认16' : v === 20 ? '常用20' : v === 26 ? '横屏26' : '宽行42'}
                  </button>
                ))}
                <input className="chipNum" type="number" min={10} max={60} value={s.srtLineChars} onChange={e => set({ srtLineChars: +e.target.value || 42 })} />
              </div>
              {check('句中标点清零（防模型早停）', 'cleanPunctuation')}
              <label>句中标点集合（命中转逗号）</label>
              <input value={s.midPunctChars} onChange={e => set({ midPunctChars: e.target.value })} />
              {check('去 Emoji', 'removeEmoji')}
              {check('去换行与多余空格', 'collapseSpaces')}
              {check('重复句号合并', 'mergePeriods')}
              {check('装饰数字还原（1️⃣/①/□3/[4]）', 'decorativeNumbers')}
              {check('Markdown 清理（** 等）', 'markdownClean')}
              {check('数字转菲律宾语单词', 'numbersToWords')}
              {check('经文 3:16 转 kabanata/talata', 'scripture')}
              {check('参考图闭眼（强制素材+侧面）', 'closedEyes')}
              <div className="row">
                <div><label>参考图数量</label><input type="number" min={1} max={4} value={s.imageCount} onChange={e => set({ imageCount: Math.min(4, Math.max(1, +e.target.value || 1)) })} /></div>
                <div><label>素材/帧模式（全局）</label>
                  <select value={s.assetMode} onChange={e => set({ assetMode: e.target.value as Settings['assetMode'] })}>
                    <option value="auto">自动（推荐）</option><option value="素材">素材</option><option value="帧">帧</option>
                  </select></div>
              </div>
              <div className="row">
                <div><label>首帧编号</label><input value={s.firstFrame} onChange={e => set({ firstFrame: e.target.value })} /></div>
                <div><label>尾帧编号（空=无）</label><input value={s.lastFrame} onChange={e => set({ lastFrame: e.target.value })} /></div>
              </div>
              <label>不可拆短语（每行一个，如人名/圣名）</label>
              <textarea style={{ minHeight: 60 }} value={s.protectedPhrases.join('\n')} onChange={e => set({ protectedPhrases: e.target.value.split('\n').map(v => v.trim()).filter(Boolean) })} />
              <label>讲者描述</label>
              <input value={s.speaker} onChange={e => set({ speaker: e.target.value })} />
              <label>固定声音身份 VOICE_LOCK（每段逐字相同，可空）</label>
              <textarea style={{ minHeight: 60 }} value={s.voiceLock} onChange={e => set({ voiceLock: e.target.value })} placeholder="例：始终是同一个约四十岁的菲律宾男性，温暖中男中音，固定同一口音与语速…" />
              <button className="alt" onClick={() => { setS(DEFAULT_SETTINGS); localStorage.removeItem('fsb-settings'); setStartText('1'); }}>恢复默认规则</button>
              <button className="alt" onClick={openConfigDir}>打开配置目录</button>
            </div>
            <div className="card muted">
              <h3>菲律宾语断行规则</h3>
              enclitic 小词（na/pa/ba/nga/raw/daw/po/ho/naman/din/lang…）不单独起段起行；虚词（ang/ng/sa/mga/dahil/upang…）不收尾；Espiritu Santo、Panginoong Jesus 等圣名短语不拆；DP 均衡分段避免孤儿短段；Taglish 混排同样适用。手动调整过的段标「手动」，改规则不覆盖，点②页「重新同步断行数据」才恢复自动。
            </div>
          </aside>
        </main>
      )}

      {prog.workspace === 2 && (
        <main>
          <section>
            <div className="card"
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f && /\.json$/i.test(f.name)) importPresets(f); }}>
              <h3>提示词预设（拖到任务/分镜应用，点击应用全部；可拖入 .json 导入）</h3>
              <div className="row">
                <input placeholder="搜索预设名称/内容/分组" value={presetQuery} onChange={e => setPresetQuery(e.target.value)} />
                <select value={presetGroup} onChange={e => setPresetGroup(e.target.value)}>
                  {presetGroups.map(g => <option key={g} value={g}>{g === '全部' ? '全部分组' : g}</option>)}
                </select>
              </div>
              <button onClick={() => setEditPreset({ id: newPresetId(), name: '', group: presetGroup === '全部' ? '默认分组' : presetGroup, template: '第一行画面与机位描述：\n\n第三行收音与禁字幕约束。' })}>添加预设</button>
              <button className="alt" onClick={() => download('提示词预设.json', exportPresetsJson(prog.presets), 'application/json')}>导出预设 JSON</button>
              <button className="alt" onClick={() => presetFileRef.current?.click()}>导入预设 JSON</button>
              <input ref={presetFileRef} type="file" accept=".json" hidden onChange={e => importPresets(e.target.files?.[0])} />
              <p className="muted">模板里留一个空行，台词自动填进空行；或写 {'{text}'} 占位。拖动预设卡可排序，拖到下方任务或回①页拖到分镜行应用。</p>
              <div className="presetGrid">
                {visiblePresets.map(p => (
                  <div className="preset" key={p.id} draggable
                    onDragStart={e => { setDragPresetId(p.id); e.dataTransfer.setData('text/preset-id', p.id); }}
                    onDragEnd={() => setDragPresetId('')}
                    onDragOver={e => { e.preventDefault(); reorderPreset(p.id); }}>
                    <div className="presetHead"><strong>{p.name}</strong><span className="muted">{p.group}</span></div>
                    <pre>{p.template}</pre>
                    <button className="mini" onClick={() => applyPresetAll(p.id)}>应用全部</button>
                    <button className="mini alt" onClick={() => setEditPreset({ ...p })}>编辑</button>
                    <button className="mini alt" onClick={() => { if (window.confirm(`删除预设「${p.name}」？`)) patchProg({ presets: prog.presets.filter(x => x.id !== p.id) }); }}>删除</button>
                  </div>
                ))}
                {!visiblePresets.length && <p className="muted">没有匹配的预设。</p>}
              </div>
              <label>两列表格粘贴批量添加（每行：名称⇥模板，模板内 \n 表示换行）</label>
              <textarea style={{ minHeight: 70 }} value={presetPaste} onChange={e => setPresetPaste(e.target.value)} placeholder={'侧面近景\t保持参考图人物不变，侧面中近景宣讲：\\n\\n仅保留人声，无字幕。'} />
              <button className="alt" onClick={() => {
                const incoming = parsePresetPaste(presetPaste, presetGroup === '全部' ? '默认分组' : presetGroup);
                if (!incoming.length) { toast('未识别到预设行：需要「名称 + Tab + 模板」。'); return; }
                patchProg({ presets: [...prog.presets, ...incoming].slice(0, 500) });
                setPresetPaste('');
                toast(`已批量添加 ${incoming.length} 个预设。`);
              }}>批量添加预设</button>
            </div>

            <div className="card">
              <h3>任务（{groups.length} 个 · {all.length} 段 · 约 {totalSec} 秒）</h3>
              <button className="alt" onClick={() => { patchProg({ manual: {} }); toast('已重新同步断行数据：手动调整清除，恢复自动分段。'); }}>重新同步断行数据</button>
              <button className="alt" onClick={exportTasks}>导出任务 JSON</button>
              <button className="alt" onClick={() => taskFileRef.current?.click()}>导入任务 JSON</button>
              <input ref={taskFileRef} type="file" accept=".json" hidden onChange={e => importTasks(e.target.files?.[0])} />
              <button className="danger" onClick={clearTasks}>清空所有任务</button>
              {groups.map((g, row) => (
                <div className="taskRow" key={row}
                  onDragOver={e => { if (dragPresetId) e.preventDefault(); }}
                  onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('text/preset-id') || dragPresetId; if (id) applyPresetTo(id, row); }}>
                  <strong>任务 {g.taskNo}</strong> {g.title} · {g.segs.length} 段 · {g.segs.reduce((a, x) => a + x.seconds, 0)}s
                  <span className="muted"> 片段名 {g.segs[0]?.shot ?? '-'} 起，拖预设到这里应用本任务</span>
                  <button className="mini alt" onClick={() => patchProg({ workspace: 1 })}>去①页查看</button>
                </div>
              ))}
              {!groups.length && <p className="muted">暂无任务，先到①页粘贴文案。</p>}
            </div>
          </section>

          <aside>
            <div className="card">
              <h3>导出（兼容火狐多账户管理器导入）</h3>
              <button onClick={() => copy(' FLOW_OMNI_TEXT_V1 JSON', exportJson(all, s))}>复制 JSON（粘贴导入）</button>
              <button onClick={() => download('flow-omni-text.json', exportJson(all, s), 'application/json')}>下载 JSON</button>
              <button onClick={() => download('flow-omni.tsv', exportTsv(all, s))}>下载六列 TSV（无BOM）</button>
              <button onClick={() => copy('6 列表格数据', sixColumnTable(groups))}>复制 6 列表格</button>
              <button onClick={() => download('subtitles.srt', makeSrt(all))}>下载 SRT 字幕</button>
              <button className="alt" onClick={() => copy('台词文本', all.map(g => g.text).join('\n'))}>复制台词</button>
              <button className="alt" onClick={exportExcel}>导出 Excel .xlsx</button>
              <p className="muted">JSON 为 FLOW_OMNI_TEXT_V1（firstFrame/lastFrame/shot/prompt/asset/seconds），与火狐多账户管理器 Flow 导入一致；先导入参考图（01.png、02.jpg…）再粘贴。复制 6 列表格是序号/图片空列/片段名/提示词/模式/时长，与火狐 TSV 列定义不同，按需选用。</p>
            </div>
            <div className="card">
              <h3>提示词预览（首段）</h3>
              <pre className="preview">{all[0]?.prompt ?? '暂无分段'}</pre>
            </div>
          </aside>
        </main>
      )}

      {menu && (
        <div className="ctxMenu" style={{ left: menu.x, top: menu.y }} onClick={e => e.stopPropagation()}>
          <div className="muted">移动选中文字「{menu.selected.trim().slice(0, 24)}…」</div>
          <button disabled={menu.seg === 0} onClick={() => doMove('prev-end')}>移到上一段结尾</button>
          <button disabled={menu.seg === 0} onClick={() => doMove('prev-start')}>移到上一段开头</button>
          <button disabled={menu.seg >= groups[menu.row].segs.length - 1} onClick={() => doMove('next-start')}>移到下一段开头</button>
          <button disabled={menu.seg >= groups[menu.row].segs.length - 1} onClick={() => doMove('next-end')}>移到下一段结尾</button>
        </div>
      )}

      {editSeg && (
        <div className="modalBg" onClick={() => setEditSeg(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} onKeyDown={modalKey(saveEditSeg)}>
            <h3>编辑分段 {groups[editSeg.row]?.segs[editSeg.seg]?.shot}</h3>
            <textarea autoFocus style={{ minHeight: 120 }} value={editSeg.text}
              onChange={e => setEditSeg({ ...editSeg, text: e.target.value })} />
            <p className="muted">清空保存=删除本段。保存后时长档、SRT、提示词自动同步，手动结果改规则不覆盖。Ctrl+Enter 保存，Esc 关闭。</p>
            <button onClick={saveEditSeg}>保存</button>
            <button className="alt" onClick={() => setEditSeg(null)}>取消</button>
          </div>
        </div>
      )}

      {editPreset && (
        <div className="modalBg" onClick={() => setEditPreset(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}
            onKeyDown={modalKey(() => document.getElementById('presetSave')?.click())}>
            <h3>{prog.presets.some(p => p.id === editPreset.id) ? '编辑预设' : '添加预设'}</h3>
            <label>名称</label>
            <input autoFocus value={editPreset.name} onChange={e => setEditPreset({ ...editPreset, name: e.target.value })} />
            <label>分组</label>
            <input value={editPreset.group} onChange={e => setEditPreset({ ...editPreset, group: e.target.value })} />
            <label>模板（留空行填台词，或写 {'{text}'}）</label>
            <textarea style={{ minHeight: 140 }} value={editPreset.template}
              onChange={e => setEditPreset({ ...editPreset, template: e.target.value })} />
            <button id="presetSave" onClick={() => {
              if (!editPreset.name.trim() || !editPreset.template.trim()) { toast('预设名称和模板不能为空。'); return; }
              const exists = prog.presets.some(p => p.id === editPreset.id);
              patchProg({ presets: exists ? prog.presets.map(p => p.id === editPreset.id ? editPreset : p) : [...prog.presets, editPreset] });
              setEditPreset(null);
              toast(`预设「${editPreset.name}」已保存。`);
            }}>保存</button>
            <button className="alt" onClick={() => setEditPreset(null)}>取消</button>
            <span className="muted">Ctrl+Enter 保存，Esc 关闭</span>
          </div>
        </div>
      )}
    </div>
  );
}
