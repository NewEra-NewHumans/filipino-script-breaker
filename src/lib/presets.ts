// 提示词预设系统：自定义/分组/搜索/拖拽应用/导入导出 JSON/模板空行与 {text} 注入。
// 全部本地，导入数据逐字段校验（不可信输入防篡改崩溃、限量限长）。

export interface Preset { id: string; name: string; group: string; template: string }

let seq = 0;
export const newPresetId = () => `p${Date.now().toString(36)}${(seq++).toString(36)}`;

export const DEFAULT_PRESETS: Preset[] = [
  {
    id: 'builtin-1', name: '标准口播三行', group: '内置',
    template: '保持参考图人物五官、发型与服装不变，中近景平视缓慢推近，讲者用菲律宾语自然宣讲，口型与台词精准同步：\n\n一镜到底顺滑运镜，不跳帧、无转场；真实现场收音，仅保留清晰人声与自然空间混响，无背景音乐；画面严禁出现文字、字幕、水印或UI图标。',
  },
  {
    id: 'builtin-2', name: '侧面祈祷', group: '内置',
    template: '保持参考图人物不变，45°～75°侧面中近景，讲者闭眼低头祈祷后缓缓睁眼，用菲律宾语轻声宣讲：\n{text}\n一镜到底，柔和自然光；仅保留清晰人声与自然空间混响，无背景音乐；画面严禁出现文字、字幕、水印。',
  },
  {
    id: 'builtin-3', name: '近景强调', group: '内置',
    template: '保持参考图人物不变，近景长焦稳拍，讲者直视镜头，用菲律宾语有力宣讲，重点词轻微点头强调：\n\n一镜到底超慢速推向特写；仅保留清晰人声，无背景音乐；画面严禁出现文字、字幕、水印或UI图标。',
  },
];

// 模板注入：含 {text} 则替换全部占位；否则填第一个空行；无空行则台词追加为第二行
export function applyPreset(template: string, text: string): string {
  const tpl = String(template || '');
  if (tpl.includes('{text}')) return tpl.split('{text}').join(text);
  const lines = tpl.split('\n');
  const emptyAt = lines.findIndex(l => l.trim() === '');
  if (emptyAt >= 0) { lines[emptyAt] = text; return lines.join('\n'); }
  if (lines.length >= 2) { lines.splice(1, 0, text); return lines.join('\n'); }
  return tpl ? `${tpl}\n${text}` : text;
}

export function sanitizePresets(raw: unknown): Preset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.filter((p): p is Record<string, unknown> => !!p && typeof p === 'object').slice(0, 500).map(p => {
    let id = typeof p.id === 'string' && p.id.length <= 64 ? p.id : newPresetId();
    if (seen.has(id)) id = newPresetId();
    seen.add(id);
    return {
      id,
      name: typeof p.name === 'string' ? p.name.slice(0, 80) : '未命名预设',
      group: typeof p.group === 'string' && p.group.trim() ? p.group.slice(0, 40) : '默认分组',
      template: typeof p.template === 'string' ? p.template.slice(0, 8000) : '',
    };
  }).filter(p => p.template.trim());
}

export function exportPresetsJson(presets: Preset[]): string {
  return JSON.stringify({ type: 'filipino_script_presets', version: 2, presets }, null, 2);
}

// 导入预设 JSON：兼容本工具格式与 flow_speak_presets v2 类结构（字段名宽容匹配）
export function parsePresetsJson(text: string): Preset[] {
  if (text.length > 5 * 1024 * 1024) throw new Error('预设文件超过 5MB，已拒绝');
  const data: unknown = JSON.parse(text);
  const list: unknown[] = Array.isArray(data) ? data
    : Array.isArray((data as Record<string, unknown>)?.presets) ? (data as Record<string, unknown>).presets as unknown[]
    : Array.isArray((data as Record<string, unknown>)?.items) ? (data as Record<string, unknown>).items as unknown[]
    : [];
  const mapped = list.filter((p): p is Record<string, unknown> => !!p && typeof p === 'object').map(p => ({
    id: typeof p.id === 'string' ? p.id : undefined,
    name: p.name ?? p.title ?? p.label,
    group: p.group ?? p.category ?? p.folder,
    template: p.template ?? p.content ?? p.prompt ?? p.text,
  }));
  const out = sanitizePresets(mapped);
  if (!out.length) throw new Error('未识别到有效预设（需要 name/template 或 name/content 字段）');
  return out;
}

// 两列表格粘贴批量添加预设：每行「名称<TAB>模板」或「名称,模板」，模板内 \n 转真换行
export function parsePresetPaste(text: string, group = '默认分组'): Preset[] {
  const out: Preset[] = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const tab = line.indexOf('\t');
    const comma = line.indexOf(',');
    const at = tab >= 0 ? tab : comma;
    if (at <= 0) continue;
    const name = line.slice(0, at).trim().slice(0, 80);
    const template = line.slice(at + 1).trim().replace(/\\n/g, '\n').slice(0, 8000);
    if (name && template) out.push({ id: newPresetId(), name, group, template });
    if (out.length >= 500) break;
  }
  return out;
}

export function searchPresets(presets: Preset[], query: string, group: string): Preset[] {
  const q = query.trim().toLowerCase();
  return presets.filter(p =>
    (group === '全部' || p.group === group) &&
    (!q || p.name.toLowerCase().includes(q) || p.template.toLowerCase().includes(q) || p.group.toLowerCase().includes(q)));
}
