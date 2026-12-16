# 验证记录
- v0.1.0：单元测试 12/12（数字/经文转写、清洗、菲律宾语样例分段验收：段首无 enclitic、段尾无虚词、圣名不拆、Amen 无孤儿段、SRT 行宽与时间连续、JSON/TSV 导入格式、素材/帧决策、表格导入）。
- 构建通过（tsc + vite），主进程语法检查通过，workflow YAML 解析通过，package-lock 干净生成（470 包）npm ci --dry-run 通过。
- 未实测：Windows/macOS 安装包真机安装、火狐多账户管理器实际粘贴导入（格式按其 v1.8.0 导入规范 FLOW_OMNI_TEXT_V1 对齐）。
