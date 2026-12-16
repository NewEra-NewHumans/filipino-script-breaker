# 菲律宾语文案智能断行工具

专为菲律宾语（Tagalog / Taglish / 菲律宾英语）短视频与 AI 视频分镜生产打造的纯离线桌面工具：把 Google 表格里的口播文案一键完成文本清洗、按视频时长智能分段、SRT 字幕断行与 AI 视频提示词批量生成，导出格式兼容火狐多账户管理器（FLOW_OMNI_TEXT_V1 JSON / 六列无 BOM TSV）。全程本地运行、零联网、不上传任何数据。

## 功能
- **文案清洗**：NFC 归一、去杂质/引号/编号、句中标点清零（防 Flow 模型早停）、逗号后小写（专名保留）、阿拉伯数字转菲律宾语单词（25 → dalawampu't lima）、经文 3:16 → kabanata tatlo, talata labing-anim、百分比/小数转写，均可开关。
- **时长智能分段**：6/8/10 秒档（可改）、语速估算（默认 15 字符/秒）、DP 均衡分段避免孤儿短段（如单独 Amen.）。
- **菲律宾语断行规则（自研）**：enclitic 小词（na/pa/ba/nga/raw/daw/po/ho/naman/din/rin/lang…）不单独起段/起行；虚词（ang/ng/sa/mga/dahil/upang…）不收尾；Espiritu Santo、Panginoong Jesus 等圣名固定短语不拆，用户可加不可拆短语；Taglish 混排适用。
- **SRT 断行**：每行字符上限可调、两行平衡、时间轴按时长档连续。
- **提示词批量生成**：三行式提示词（机位轮换/台词/收音无字幕约束 + 可选 VOICE_LOCK 固定声音身份）；素材/帧模式自动决策（≥3 图或闭眼强制素材、设尾帧强制帧）。
- **导入**：Google 表格直接复制粘贴（TSV）、CSV/TSV/TXT 文件；每行一篇，两列时首列为标题。
- **规则设置**：语速、时长档、SRT 行宽、清洗开关、参考图数量/编号、讲者与声音身份，本地持久化。

## 下载与安装
GitHub Releases 提供 Windows 安装版/免安装版、macOS DMG（arm64/x64）/zip 免安装版。未做代码签名，首次打开 Windows 选「更多信息→仍要运行」，macOS 右键打开。

## 与火狐多账户管理器配合
先在管理器 Flow 新建任务里导入参考图（01.png、02.jpg…），再把本工具复制的 JSON 粘贴导入，或选择下载的 JSON/TSV 文件导入。导入只生成草稿片段，不自动生成。

## 开发
```bash
npm ci
npm test        # 菲律宾语样例断行验收等 12 项
npm run build
npm run electron
```
打包：`npm run dist:win` / `npm run dist:mac`；GitHub Actions workflow 手动 Run workflow 填版本号自动发布四种包。

## 隐私与安全
Electron 沙箱隔离、contextIsolation、CSP、主进程拦截一切外部网络请求、无业务 IPC 面；文案与设置只存本机。
