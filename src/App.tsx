import { useMemo, useState } from 'react';
import { DEFAULT_SETTINGS, Settings, sanitizeSettings, parseTable, segmentText, makeSrt, exportJson, exportTsv } from './lib/breaker';

const SAMPLE = 'Mahal kong mga kapatid, huwag kayong matakot sapagkat ang Diyos ay kasama ninyo sa bawat araw. Sabi sa Juan 3:16, gayon na lamang ang pag-ibig ng Diyos sa sanlibutan kaya ibinigay niya ang kanyang bugtong na Anak. Kung ikaw ay pagod na pagod na at tila wala nang pag-asa, lumapit ka sa Panginoon nang may pananampalataya. Ang Espiritu Santo ang gagabay sa iyo, magbibigay ng kapayapaan sa iyong puso, at magpapalakas sa iyo sa gitna ng pagsubok. Amen.';

function download(name: string, content: string, type = 'text/plain;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

export default function App() {
  const [input, setInput] = useState(SAMPLE);
  const [s, setS] = useState<Settings>(() => {
    try { return sanitizeSettings(JSON.parse(localStorage.getItem('fsb-settings') || '{}')); }
    catch { return DEFAULT_SETTINGS; }
  });
  const [msg, setMsg] = useState('');
  const set = (patch: Partial<Settings>) => setS(prev => {
    const next = { ...prev, ...patch };
    localStorage.setItem('fsb-settings', JSON.stringify(next));
    return next;
  });
  const rows = useMemo(() => parseTable(input), [input]);
  const groups = useMemo(() => rows.map((r, i) => ({ ...r, segs: segmentText(r.text, s, i + 1) })), [rows, s]);
  const all = groups.flatMap(g => g.segs);
  const totalSec = all.reduce((a, g) => a + g.seconds, 0);

  const onFile = async (f: File | undefined) => { if (!f) return; if (f.size > 5 * 1024 * 1024) { setMsg('文件超过 5MB，已拒绝导入（防界面卡死）。请拆分后重试。'); return; } setInput(await f.text()); };
  const copy = async (label: string, text: string) => { await navigator.clipboard.writeText(text); setMsg(`已复制${label}，可粘贴到火狐多账户管理器 Flow 新建任务。`); };

  return (
    <div>
      <header>
        <div><h1>菲律宾语文案智能断行工具</h1><small>Tagalog / Taglish / 菲律宾英语 · 纯本地零联网 · 不上传任何数据</small></div>
        <span className="badge">离线版 v0.1.1</span>
      </header>
      <main>
        <section>
          <div className="card">
            <h3>① 粘贴文案（Google 表格直接复制粘贴，或导入 CSV/TSV/TXT）</h3>
            <p className="muted">每行一篇；两列时第一列作标题。表格里选中单元格 Ctrl+C，回来 Ctrl+V 即可。</p>
            <textarea value={input} onChange={e => setInput(e.target.value)} placeholder="Mahal kong mga kapatid, huwag kayong matakot..." />
            <input type="file" accept=".csv,.tsv,.txt" onChange={e => onFile(e.target.files?.[0])} />
            <button className="alt" onClick={() => setInput(SAMPLE)}>载入菲律宾语样例</button>
            <span className="muted">共 {rows.length} 篇 → {all.length} 段 · 总时长约 {totalSec} 秒</span>
          </div>

          {groups.map(g => (
            <div className="card" key={g.title + g.segs[0]?.shot}>
              <h3>{g.title}（{g.segs.length} 段）</h3>
              <table><thead><tr><th>分镜</th><th>台词（清洗后）</th><th>字符/秒数</th><th>SRT 断行</th><th>模式</th></tr></thead>
                <tbody>{g.segs.map(seg => (
                  <tr key={seg.shot}><td>{seg.shot}</td><td>{seg.text}</td>
                    <td>{seg.chars} 字<br />{seg.seconds}s（估 {seg.estSeconds}s）</td>
                    <td>{seg.srtLines.map((l, i) => <div key={i}>{l}</div>)}</td><td>{seg.asset}</td></tr>
                ))}</tbody></table>
            </div>
          ))}

          <div className="card">
            <h3>② 导出（兼容火狐多账户管理器导入）</h3>
            <button onClick={() => copy(' FLOW_OMNI_TEXT_V1 JSON', exportJson(all, s))}>复制 JSON（粘贴导入）</button>
            <button onClick={() => download('flow-omni-text.json', exportJson(all, s), 'application/json')}>下载 JSON</button>
            <button onClick={() => download('flow-omni.tsv', exportTsv(all, s))}>下载六列 TSV（无BOM）</button>
            <button onClick={() => download('subtitles.srt', makeSrt(all))}>下载 SRT 字幕</button>
            <button className="alt" onClick={() => copy('台词文本', all.map(g => g.text).join('\n'))}>复制台词</button>
            {msg && <p className="ok">{msg}</p>}
            <p className="muted">JSON 格式为 FLOW_OMNI_TEXT_V1（firstFrame/lastFrame/shot/prompt/asset/seconds），与火狐多账户管理器 v1.8.0 的 Flow 导入一致；先在管理器里导入参考图（01.png、02.jpg…）再粘贴 JSON。</p>
          </div>
        </section>

        <aside>
          <div className="card">
            <h3>规则设置</h3>
            <div className="row">
              <div><label>语速（字符/秒）</label><input type="number" min={8} max={25} value={s.charsPerSecond} onChange={e => set({ charsPerSecond: +e.target.value || 15 })} /></div>
              <div><label>SRT 每行字符上限</label><input type="number" min={20} max={60} value={s.srtLineChars} onChange={e => set({ srtLineChars: +e.target.value || 42 })} /></div>
            </div>
            <label>时长档（秒，逗号分隔）</label>
            <input value={s.tierSeconds.join(',')} onChange={e => set({ tierSeconds: e.target.value.split(',').map(v => parseInt(v)).filter(v => v > 0) })} />
            <label><input type="checkbox" style={{ width: 'auto' }} checked={s.cleanPunctuation} onChange={e => set({ cleanPunctuation: e.target.checked })} /> 句中标点清零（防模型早停）</label><br />
            <label><input type="checkbox" style={{ width: 'auto' }} checked={s.numbersToWords} onChange={e => set({ numbersToWords: e.target.checked })} /> 数字转菲律宾语单词</label><br />
            <label><input type="checkbox" style={{ width: 'auto' }} checked={s.scripture} onChange={e => set({ scripture: e.target.checked })} /> 经文 3:16 转 kabanata/talata</label><br />
            <label><input type="checkbox" style={{ width: 'auto' }} checked={s.closedEyes} onChange={e => set({ closedEyes: e.target.checked })} /> 参考图闭眼（强制素材模式+侧面机位）</label>
            <div className="row">
              <div><label>参考图数量</label><input type="number" min={1} max={4} value={s.imageCount} onChange={e => set({ imageCount: Math.min(4, Math.max(1, +e.target.value || 1)) })} /></div>
              <div><label>素材/帧模式</label>
                <select value={s.assetMode} onChange={e => set({ assetMode: e.target.value as Settings['assetMode'] })}>
                  <option value="auto">自动（推荐）</option><option value="素材">素材</option><option value="帧">帧</option>
                </select></div>
            </div>
            <div className="row">
              <div><label>首帧编号</label><input value={s.firstFrame} onChange={e => set({ firstFrame: e.target.value })} /></div>
              <div><label>尾帧编号（空=无）</label><input value={s.lastFrame} onChange={e => set({ lastFrame: e.target.value })} /></div>
            </div>
            <label>不可拆短语（每行一个，如人名/圣名）</label>
            <textarea style={{ minHeight: 70 }} value={s.protectedPhrases.join('\n')} onChange={e => set({ protectedPhrases: e.target.value.split('\n').map(v => v.trim()).filter(Boolean) })} />
            <label>讲者描述</label>
            <input value={s.speaker} onChange={e => set({ speaker: e.target.value })} />
            <label>固定声音身份 VOICE_LOCK（每段逐字相同，可空）</label>
            <textarea style={{ minHeight: 70 }} value={s.voiceLock} onChange={e => set({ voiceLock: e.target.value })} placeholder="例：始终是同一个约四十岁的菲律宾男性，温暖中男中音，固定同一口音与语速…" />
            <button className="alt" onClick={() => { setS(DEFAULT_SETTINGS); localStorage.removeItem('fsb-settings'); }}>恢复默认规则</button>
          </div>
          <div className="card muted">
            <h3 style={{ color: '#e8eef4' }}>菲律宾语断行规则</h3>
            enclitic 小词（na/pa/ba/nga/raw/daw/po/ho/naman/din/lang…）不单独起段起行；虚词（ang/ng/sa/mga/dahil/upang…）不收尾；Espiritu Santo、Panginoong Jesus 等圣名短语不拆；DP 均衡分段避免孤儿短段；Taglish 混排同样适用。
          </div>
        </aside>
      </main>
    </div>
  );
}
