import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SETTINGS, sanitizeSettings, cleanText, segmentText, buildSegmentsFromTexts,
  moveSelection, parseTable, breakColumn, srtColumn, countColumn, sixColumnTable,
  restoreDecorativeNumbers, modeMaxChars, assignTier, ArticleGroup,
} from '../src/lib/breaker';
import { applyPreset, parsePresetsJson, parsePresetPaste, exportPresetsJson, sanitizePresets, searchPresets } from '../src/lib/presets';
import { buildXlsx, crc32 } from '../src/lib/xlsx';

const S = { ...DEFAULT_SETTINGS };
const LONG = 'Mahal kong mga kapatid, huwag kayong matakot sapagkat ang Diyos ay kasama ninyo sa bawat araw. ' +
  'Sabi sa Juan 3:16, gayon na lamang ang pag-ibig ng Diyos sa sanlibutan kaya ibinigay niya ang kanyang bugtong na Anak. ' +
  'Kung ikaw ay pagod na pagod na at tila wala nang pag-asa, lumapit ka sa Panginoon nang may pananampalataya. Amen.';

describe('时长档上下限与分段模式', () => {
  it('严格8s 每段不超过 8s 上限字符', () => {
    const segs = segmentText(LONG, { ...S, segmentMode: 'strict8' });
    expect(modeMaxChars({ ...S, segmentMode: 'strict8' })).toBe(120);
    for (const g of segs) expect(g.chars).toBeLessThanOrEqual(121);
  });
  it('禁用 10s 档后不再分配 10 秒', () => {
    const bounds = S.tierBounds.map(t => t.seconds === 10 ? { ...t, enabled: false } : t);
    const segs = segmentText(LONG, { ...S, tierBounds: bounds });
    for (const g of segs) expect(g.seconds).not.toBe(10);
    expect(assignTier(140, { ...S, tierBounds: bounds })).toBe(8);
  });
  it('温和均衡段数不少于智能自然', () => {
    expect(segmentText(LONG, { ...S, segmentMode: 'gentle' }).length)
      .toBeGreaterThanOrEqual(segmentText(LONG, S).length);
  });
  it('旧设置 tierSeconds 迁移为上下限', () => {
    const s = sanitizeSettings({ tierSeconds: [8, 10] });
    expect(s.tierBounds.map(t => t.seconds)).toEqual([8, 10]);
    expect(s.tierBounds[1].maxChars).toBe(150);
  });
});

describe('清洗开关与装饰数字', () => {
  it('装饰数字还原', () => {
    expect(restoreDecorativeNumbers('1️⃣ ② □3 [4] （5）')).toBe('1 2 3 4 5');
    expect(cleanText('② **Mahal** kong kapatid... manalig ka!!', S)).not.toMatch(/[*②]|\.\./);
  });
  it('关掉数字转写保留数字，句中标点集合可自定义', () => {
    expect(cleanText('May 25 tao; dumating sila.', { ...S, numbersToWords: false })).toContain('25');
    expect(cleanText('Mahal ka; manalig ka.', { ...S, midPunctChars: '' })).toContain(';');
  });
});

describe('粘贴拆分与带换行单元格', () => {
  it('Excel 带内部换行单元格精确解析', () => {
    const rows = parseTable('标题1\t"第一行\n第二行 mahal kong kapatid"\n标题2\tIkalawang teksto dito.', 'excel');
    expect(rows).toHaveLength(2);
    expect(rows[0].text).toContain('第二行');
    expect(rows[1].title).toBe('标题2');
  });
  it('四种拆分方式', () => {
    expect(parseTable('a\nb\nc', 'merge')).toHaveLength(1);
    expect(parseTable('a\n\nb', 'blank')).toHaveLength(2);
    expect(parseTable('a\nb', 'line')).toHaveLength(2);
    expect(parseTable('maikling linya\nisa pa', 'smart')).toHaveLength(1); // 单篇多行合并
  });
});

describe('手动微调', () => {
  it('划词移到下一段开头并保留全文', () => {
    const texts = ['Mahal kong kapatid huwag kang matakot.', 'Manalig ka sa Diyos palagi.'];
    const out = moveSelection(texts, 0, 'huwag kang matakot', 'next-start')!;
    expect(out[1].toLowerCase()).toContain('huwag kang matakot');
    expect(out.join(' ')).toContain('Mahal kong kapatid');
  });
  it('手动段重建同步时长与分镜号（起始编号）', () => {
    const segs = buildSegmentsFromTexts(['Mahal kong kapatid.', 'Manalig ka sa Diyos at huwag kang matakot sapagkat kasama mo siya.'], S, 11, 'auto', true);
    expect(segs[0].shot).toBe('11-1');
    expect(segs[1].shot).toBe('11-2');
    expect(segs[0].manual).toBe(true);
    expect(segs[1].start).toBe(segs[0].end);
  });
  it('每任务素材/帧覆盖，闭眼硬规则优先', () => {
    expect(segmentText(LONG, S, 1, '帧')[0].asset).toBe('帧');
    expect(segmentText(LONG, { ...S, closedEyes: true }, 1, '帧')[0].asset).toBe('素材');
  });
});

describe('批量回填列', () => {
  const groups: ArticleGroup[] = [1, 2].map(n => ({
    title: `文案${n}`, original: LONG, cleaned: cleanText(LONG, S),
    segs: segmentText(LONG, S, 10 + n), taskNo: 10 + n,
  }));
  it('断行列/SRT列/片段数列每篇一格', () => {
    expect(breakColumn(groups).split('\n"').length).toBeGreaterThanOrEqual(1);
    expect(countColumn(groups)).toBe(`${groups[0].segs.length}\n${groups[1].segs.length}`);
    expect(srtColumn(groups)).toContain('Mahal');
  });
  it('6 列表格列定义与片段名递增', () => {
    const t = sixColumnTable(groups);
    expect(t).toContain('11\t\t11-1\t');
    expect(t).toContain('12\t\t12-1\t');
  });
});

describe('提示词预设系统', () => {
  it('空行注入与 {text} 注入', () => {
    expect(applyPreset('第一行\n\n第三行', '台词')).toBe('第一行\n台词\n第三行');
    expect(applyPreset('说：{text} 结束', '台词')).toBe('说：台词 结束');
    expect(applyPreset('只有一行', '台词')).toBe('只有一行\n台词');
  });
  it('导入导出 JSON 与宽容字段', () => {
    const json = exportPresetsJson([{ id: 'a', name: 'n', group: 'g', template: 't\n\nx' }]);
    expect(parsePresetsJson(json)[0].name).toBe('n');
    const legacy = JSON.stringify({ presets: [{ title: '旧', category: '组', content: '模板\n\n尾' }] });
    expect(parsePresetsJson(legacy)[0]).toMatchObject({ name: '旧', group: '组' });
    expect(() => parsePresetsJson('{"presets":[]}')).toThrow();
  });
  it('两列粘贴批量添加与搜索分组', () => {
    const list = parsePresetPaste('预设一\t第一行\\n\\n第三行\n预设二\t模板二', '我的组');
    expect(list).toHaveLength(2);
    expect(list[0].template).toContain('\n\n');
    expect(searchPresets(list, '预设一', '全部')).toHaveLength(1);
    expect(searchPresets(list, '', '我的组')).toHaveLength(2);
    expect(sanitizePresets([{ name: 1, template: '' }, null])).toHaveLength(0);
  });
});

describe('Excel 导出', () => {
  it('生成合法 ZIP 结构的 xlsx 且转义公式', () => {
    const bytes = buildXlsx([['序号', '文案'], ['1', '=cmd & <b>']]);
    expect(bytes[0]).toBe(0x50); expect(bytes[1]).toBe(0x4B); // PK
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('&amp;');
    expect(text).not.toContain('>cmd & <b>');
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xCBF43926);
  });
});
