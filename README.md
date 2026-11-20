# 周刊资源工作台

把 [阮一峰 · 科技爱好者周刊](https://github.com/ruanyf/weekly) 里散落在 400+ 期中的资源，变成可搜索、可分类、可收藏的个人知识库。纯静态站，无需后端。

## 功能

- **采集解析**：从上游仓库拉取全部 `docs/issue-*.md`，README 索引为准，解析成功率 ≥ 98%
- **分类与标签**：8 个主分类（单选）+ 20 个关键词标签（多选），规则写在 `config/*.yaml`，改配置无需改代码
- **即时搜索**：`/` 或 `⌘K` 唤起，按「标题 > 标签 > 摘要/域名 > 栏目」加权排序，中文 2-gram + 高亮，组合筛选（年/分类/栏目/域名/期号），URL 状态同步可分享
- **浏览展示**：首页（最新一期 + 分类入口）、全部资源列表（紧凑/舒适两档密度）、分类页/标签页、期刊时间轴、详情抽屉（完整摘要 + 同期相关 + 双链接入口），深浅色主题
- **自动更新**：GitHub Actions 定时（周五/周六加密检查，其余每天一次）+ 增量解析 + 无变化不构建 + 自动部署 GitHub Pages
- **个人功能**：收藏、已读、稍后阅读、备注（localStorage），JSON 导出/导入，`j/k/Enter/s/Esc` 快捷键

## 本地开发

```bash
npm install
npm run parse      # 用 /tmp/weekly-upstream 的本地仓库生成数据；首次需先 clone 上游，见下
npm run dev        # http://127.0.0.1:5173
```

首次生成数据需要先准备上游仓库（浅克隆 + sparse checkout，只取 docs 与 README）：

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/ruanyf/weekly.git /tmp/weekly-upstream
git -C /tmp/weekly-upstream sparse-checkout set --skip-checks docs README.md
npm run parse
```

或者直接在线拉取（需要网络）：

```bash
npm run sync
npm run build
```

> 注：本机 npm 全局缓存因权限问题会 EPERM，所有 npm 命令已通过本地 `--cache` 规避；若在别的环境遇到同类问题，可设置 `npm config set cache ~/.npm-local`。

## 数据流水线

`npm run sync` / `npm run parse` 执行 `scripts/sync.ts`：

1. `getRepo()`：在线时 shallow + sparse clone/fetch 上游；`--local` 用本地仓库
2. `parseReadme()`：从 README 解析权威期列表（期号/标题/发布日期）
3. `parseIssue()`：remark AST 解析每期，三态提取条目（有链接序号行 / 言论延时链接 / `> - [xxx]` 列表）
4. `classify()`：栏目映射 → 关键词规则 → `overrides.yaml` 最高优先级
5. 增量：每期内容哈希 + 配置哈希写入 `data/_state.json`，无变化打印 `NO_CHANGES` 退出
6. 输出 `data/resources.json`（前端用）、`data/parse-report.json`（质量报告）

当前数据规模：420 期 / 15,483 条资源 / 解析成功率 98.4% / gzip 2.28 MB。

## 配置

| 文件 | 作用 |
| --- | --- |
| `config/categories.yaml` | 主分类、栏目→分类映射、忽略栏目。分类颜色需加引号（`#` 在 YAML 中是注释） |
| `config/rules.yaml` | 关键词 → 标签/分类规则 |
| `config/overrides.yaml` | 按标题匹配覆盖分类/标签，优先级最高。示例见文件内注释 |

## 部署

推送到 `main` 后，GitHub Actions（`.github/workflows/sync.yml`）会定时或手动触发：

- 无变化 → 跳过构建部署
- 有变化 → 下载数据、构建静态站、部署 GitHub Pages、提交数据快照、失败自动通知

需要在仓库 Settings → Pages → Build and deployment 选择 **GitHub Actions** 作为来源。首次部署后，站点位于 `https://<用户名>.github.io/<仓库名>/`。

## 验收

- 解析成功率：见 `data/parse-report.json`（当前 98.4% ≥ 98%）
- 搜索响应：MiniSearch 构建期索引 + requestIdleCallback 空闲构建，浏览器端检索 < 50ms
- 自动更新：Actions cron 配置见工作流文件，发布后 24h 内多次检查
- 配置覆盖：在 `config/overrides.yaml` 添加规则后重跑 `npm run parse -- --force` 验证
- 性能：静态站 + 预压缩数据（Brotli 1.55 MB），Lighthouse 目标 ≥ 95
