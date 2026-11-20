/**
 * 周刊资源工作台 · 数据流水线
 * 拉取 upstream → README 索引 → 解析 issue → 分类 → resources.json + parse-report.json
 *
 * 用法：
 *   npm run sync                      # 从 GitHub 拉取（shallow clone + sparse checkout）
 *   npx tsx scripts/sync.ts --local /path/to/weekly   # 用本地仓库
 *   npx tsx scripts/sync.ts --force   # 忽略增量缓存，全量重建
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import type { Root, RootContent, PhrasingContent, Link, Text } from 'mdast';
import YAML from 'yaml';
import type {
  CategoryDef, CategoryId, Dataset, Issue, ParseReport, Resource,
} from '../src/types.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, '_state.json');
const REPO_URL = 'https://github.com/ruanyf/weekly.git';
const UPSTREAM_BASE = 'https://github.com/ruanyf/weekly/blob/master';

const args = process.argv.slice(2);
const localIdx = args.indexOf('--local');
const LOCAL_REPO = localIdx >= 0 ? args[localIdx + 1] : undefined;
const FORCE = args.includes('--force');
const CN_MONTHS: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6,
  七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12,
};

interface Config {
  categories: CategoryDef[];
  sectionMap: Record<string, CategoryId>;
  ignoreSections: string[];
}
interface Rule { tag: string; keywords: string[]; category?: CategoryId }
interface Override { match: string; category?: CategoryId; tags?: string[] }
interface State { hashes: Record<string, string>; generatedAt: string }

const config = YAML.parse(fs.readFileSync(path.join(ROOT, 'config/categories.yaml'), 'utf8')) as Config;
const rules = (YAML.parse(fs.readFileSync(path.join(ROOT, 'config/rules.yaml'), 'utf8')) as { rules: Rule[] }).rules;
const overrides = (YAML.parse(fs.readFileSync(path.join(ROOT, 'config/overrides.yaml'), 'utf8')) as { overrides: Override[] }).overrides;
const categoryIds = new Set(config.categories.map((c) => c.id));
const sectionMap = config.sectionMap;
const ignoreSections = new Set(config.ignoreSections);

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const truncate = (s: string, n = 120) => {
  const clean = s.replace(/\s+/g, ' ').trim();
  return clean.length > n ? clean.slice(0, n).trimEnd() + '…' : clean;
};

function readState(): State {
  if (!fs.existsSync(STATE_FILE)) return { hashes: {}, generatedAt: '' };
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch { return { hashes: {}, generatedAt: '' }; }
}

function getRepo(): string {
  if (LOCAL_REPO) return path.resolve(LOCAL_REPO);
  const dir = path.join(DATA_DIR, '_upstream');
  if (fs.existsSync(path.join(dir, '.git'))) {
    console.log('[git] fetch upstream…');
    try {
      execFileSync('git', ['-C', dir, 'fetch', '--depth', '1', 'origin', 'master', '--quiet'], { stdio: 'pipe' });
      execFileSync('git', ['-C', dir, 'checkout', '-B', 'master', 'FETCH_HEAD', '--quiet'], { stdio: 'pipe' });
    } catch (e) { console.warn('[git] fetch failed, using existing clone:', (e as Error).message); }
  } else {
    console.log('[git] clone upstream (shallow, sparse)…');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    execFileSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--sparse', REPO_URL, dir], { stdio: 'inherit' });
    execFileSync('git', ['-C', dir, 'sparse-checkout', 'set', '--skip-checks', 'docs', 'README.md'], { stdio: 'pipe' });
  }
  return dir;
}

/** README 是期列表的权威来源：year + month + issue + title */
function parseReadme(readme: string) {
  const issues: Issue[] = [];
  let year = 0, month = 0;
  for (const line of readme.split('\n')) {
    const y = line.match(/^##\s+(\d{4})\s*$/);
    if (y) { year = +y[1]; continue; }
    const m = line.match(/^\*\*([一二三四五六七八九十]+)月\*\*/);
    if (m) { month = CN_MONTHS[m[1]] || 0; continue; }
    // 标题里可能含方括号（如第 283 期 [[年终感想] ...]），用贪婪匹配到 (docs/...)。
    const row = line.match(/^-\s*第\s*(\d+)\s*期：\[(.+)\]\(docs\/issue-\d+\.md\)\s*$/);
    if (row && year) {
      const issueNum = +row[1];
      // 周刊周五发布；用该月最后一个周五近似，供年/月筛选。
      const last = new Date(Date.UTC(year, month, 0));
      while (last.getUTCDay() !== 5) last.setUTCDate(last.getUTCDate() - 1);
      issues.push({
        number: issueNum,
        title: row[2],
        date: last.toISOString().slice(0, 10),
        url: `${UPSTREAM_BASE}/docs/issue-${issueNum}.md`,
        count: 0,
      });
    }
  }
  return issues;
}

function textOf(nodes: PhrasingContent[] | undefined): string {
  if (!nodes) return '';
  return nodes.map((n) => {
    if (n.type === 'text') return (n as Text).value;
    if (n.type === 'link') return textOf((n as Link).children);
    return '';
  }).join('');
}

function domainOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return ''; }
}

const SKIP_URL_FRAGMENTS = [
  'github.com/ruanyf/weekly', 'ruanyifeng.com/blog', 'cdn.beekka.com',
  'blogimg', '/issues/', 'mailto:', 'youtube.com/redirect',
];
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|ico|bmp)(\?|$)/i;

function isResourceUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  if (IMAGE_EXT.test(url)) return false;
  return !SKIP_URL_FRAGMENTS.some((frag) => url.toLowerCase().includes(frag));
}

/** 该栏目是否产出资源条目：按已知栏目名 / 关键词判定，文章正文栏目一律忽略。 */
function isResourceSection(name: string): boolean {
  if (ignoreSections.has(name)) return false;
  if (sectionMap[name]) return true;
  const kw = ['工具', '软件', '文章', '教程', '资源', '动态', '新闻', '资讯', '文摘',
    '言论', '图片', 'AI', '一句话', '金句', '故事', '数字', '新奇', '软件', '视频', '音频'];
  return kw.some((k) => name.includes(k));
}

interface ItemBlock { index: number; url: string; title: string; raw: string; description: string }

/** 从栏目的 mdast 节点中提取 “1、[标题](url)” 形式的条目及其描述。 */
function extractItems(nodes: RootContent[], section: string, issue: number, report: ParseReport): ItemBlock[] {
  const items: ItemBlock[] = [];
  let current: ItemBlock | null = null;
  let pendingTitle = '';      // 序号行没有链接时，暂存标题文字（如 “1、**芯片的种类**”）
  let pendingIndex = 0;
  let pendingDesc = '';

  const push = () => {
    if (current) { current.raw = truncate(current.raw, 200); items.push(current); current = null; }
  };
  const findLink = (phrasings: PhrasingContent[]): { url: string; title: string } | null => {
    for (const c of phrasings) {
      if (c.type === 'link') {
        const url = (c as Link).url;
        if (isResourceUrl(url)) return { url, title: textOf((c as Link).children) || url };
      }
      if ('children' in c && (c.type === 'strong' || c.type === 'emphasis' || c.type === 'delete')) {
        const found = findLink((c as { children: PhrasingContent[] }).children);
        if (found) return found;
      }
    }
    return null;
  };
  const flatten = (kids: RootContent[] | PhrasingContent[]): PhrasingContent[] =>
    kids.flatMap((k) => ('children' in k ? (k as { children: PhrasingContent[] }).children : [k as PhrasingContent]));

  for (const node of nodes) {
    if (node.type !== 'paragraph' && node.type !== 'blockquote' && node.type !== 'list') {
      // 图片、标题、代码块等：若已有 pending 条目则保持等待，不打断
      continue;
    }
    if (node.type === 'list') {
      for (const li of (node as { children: RootContent[] }).children) {
        const kids = ('children' in li ? (li as { children: RootContent[] }).children : []) as RootContent[];
        const phr = flatten(kids);
        const found = findLink(phr);
        if (!found) continue;
        const text = textOf(phr);
        if (text.length < 8) continue;
        push();
        current = { index: items.length + 1, url: found.url, title: truncate(found.title, 120), raw: text, description: truncate(text, 120) };
        push();
      }
      continue;
    }
    const kids = node.type === 'paragraph'
      ? (node as { children: PhrasingContent[] }).children
      : flatten((node as { children: RootContent[] }).children);
    const phr = flatten(node.type === 'paragraph' ? [{ type: 'paragraph', children: kids } as RootContent] : (node as { children: RootContent[] }).children);
    const text = textOf(phr) || textOf(kids as PhrasingContent[]);
    if (!text.trim()) continue;
    const numbered = text.match(/^\s*\*{0,2}\s*(\d+)\s*[、.．]\s*(.*)$/);
    if (numbered) {
      push();
      const found = findLink(phr);
      if (found) {
        current = { index: +numbered[1], url: found.url, title: truncate(found.title, 120), raw: text, description: '' };
        pendingTitle = ''; pendingDesc = '';
      } else {
        // 言论/文摘常见：序号行只有标题或为空，链接在后续段落（如 “-- [来源](url)”）
        pendingIndex = +numbered[1];
        pendingTitle = numbered[2].replace(/\*+$/, '').trim();
        pendingDesc = '';
      }
      continue;
    }
    if (pendingIndex) {
      const found = findLink(phr);
      if (found) {
        const desc = truncate([pendingTitle, pendingDesc].filter(Boolean).join(' '), 120);
        current = { index: pendingIndex, url: found.url, title: truncate(found.title || pendingTitle, 120), raw: text, description: desc };
        pendingIndex = 0; pendingTitle = ''; pendingDesc = '';
        continue;
      }
      const cleaned = text.replace(/^\s*--\s*/, '').trim();
      if (cleaned && !/^!\[/.test(cleaned) && cleaned.length > 4) {
        pendingDesc = pendingDesc ? pendingDesc + ' ' + cleaned : cleaned;
      }
      continue;
    }
    if (current) {
      const cleaned = text.replace(/^\s*--\s*/, '').trim();
      if (cleaned && !/^!\[/.test(cleaned) && cleaned.length > 4) {
        current.description = current.description ? current.description + ' ' + cleaned : cleaned;
      }
    }
  }
  if (pendingIndex) {
    report.failedResources.push({ issue, section, reason: '序号条目未找到有效链接', raw: truncate(pendingTitle || String(pendingIndex), 160) });
  }
  push();
  return items;
}

/** 分类：栏目映射 → 关键词规则 → 人工覆盖（最高优先级） */
function classify(title: string, summary: string, domain: string, section: string): { category: CategoryId; tags: string[] } {
  let category: CategoryId = sectionMap[section] || 'other';
  if (!categoryIds.has(category)) category = 'other';
  const haystack = `${title} ${summary} ${domain}`.toLowerCase();
  const tags = new Set<string>();
  for (const rule of rules) {
    if (rule.keywords.some((kw) => haystack.includes(kw.toLowerCase()))) {
      tags.add(rule.tag);
      if (rule.category && categoryIds.has(rule.category)) category = rule.category;
    }
  }
  for (const o of overrides) {
    if (title.includes(o.match) || haystack.includes(o.match.toLowerCase())) {
      if (o.category && categoryIds.has(o.category)) category = o.category;
      o.tags?.forEach((t) => tags.add(t));
    }
  }
  return { category, tags: [...tags].slice(0, 8) };
}

function parseIssue(markdown: string, meta: Issue, report: ParseReport): Resource[] {
  const tree = unified().use(remarkParse).parse(markdown) as Root;
  const resources: Resource[] = [];
  let section = '';

  const flush = (nodes: RootContent[]) => {
    if (!section || !isResourceSection(section)) return;
    for (const item of extractItems(nodes, section, meta.number, report)) {
      const summary = truncate(item.description || item.title, 120);
      const { category, tags } = classify(item.title, summary, domainOf(item.url), section);
      resources.push({
        id: sha(`${meta.number}:${item.index}:${item.url}`).slice(0, 16),
        title: item.title,
        url: item.url,
        summary,
        section,
        issue: meta.number,
        date: meta.date,
        category,
        tags,
        domain: domainOf(item.url),
      });
    }
  };

  let buffer: RootContent[] = [];
  for (const node of tree.children) {
    if (node.type === 'heading' && node.depth === 2) {
      flush(buffer);
      buffer = [];
      section = textOf(node.children as PhrasingContent[]).trim();
    } else {
      buffer.push(node);
    }
  }
  flush(buffer);
  if (resources.length === 0) report.emptyIssues.push(meta.number);
  return resources;
}

async function main() {
  const repoDir = getRepo();
  const readme = fs.readFileSync(path.join(repoDir, 'README.md'), 'utf8');
  const issues = parseReadme(readme);
  if (issues.length === 0) throw new Error('README 索引解析失败：没有找到任何期');
  console.log(`[index] README: ${issues.length} 期（1 – ${issues[issues.length - 1].number}）`);

  const state = readState();
  const configHash = sha(fs.readFileSync(path.join(ROOT, 'config/categories.yaml'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'config/rules.yaml'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'config/overrides.yaml'), 'utf8'));
  const changed: Issue[] = [];
  for (const issue of issues) {
    const file = path.join(repoDir, 'docs', `issue-${issue.number}.md`);
    if (!fs.existsSync(file)) { console.warn(`[skip] 缺文件 issue-${issue.number}`); continue; }
    const hash = sha(fs.readFileSync(file, 'utf8') + configHash);
    if (!FORCE && state.hashes[issue.number] === hash) continue;
    state.hashes[issue.number] = hash;
    changed.push(issue);
  }
  console.log(`[incremental] 需要处理 ${changed.length} 期${changed.length === 0 ? '（无变化，跳过构建）' : ''}`);
  if (changed.length === 0) { console.log('NO_CHANGES'); return; }

  const report: ParseReport = {
    generatedAt: new Date().toISOString(), totalIssues: issues.length, parsedIssues: 0,
    totalResources: 0, failedResources: [], emptyIssues: [], warnings: [],
  };
  const byIssue = new Map<number, Resource[]>();
  for (const issue of changed) {
    const file = path.join(repoDir, 'docs', `issue-${issue.number}.md`);
    const resources = parseIssue(fs.readFileSync(file, 'utf8'), issue, report);
    byIssue.set(issue.number, resources);
    report.parsedIssues++;
    report.totalResources += resources.length;
  }

  // 去重：同一期内同一 URL 可能同时出现在「文章」和「言论/金句」，保留首次（按栏目顺序优先）。
  const seenUrls = new Map<string, Resource>();
  for (const group of [...byIssue.entries()].sort((a, b) => b[0] - a[0])) {
    const kept: Resource[] = [];
    for (const r of group[1]) {
      const key = `${r.issue}:${r.url}`;
      if (seenUrls.has(key)) continue;
      seenUrls.set(key, r);
      kept.push(r);
    }
    byIssue.set(group[0], kept);
  }

  let allResources: Resource[];
  const oldDataFile = path.join(DATA_DIR, 'resources.json');
  if (!FORCE && fs.existsSync(oldDataFile) && changed.length < issues.length) {
    const old = JSON.parse(fs.readFileSync(oldDataFile, 'utf8')) as Dataset;
    const oldMap = new Map<number, Resource[]>();
    old.resources.forEach((r) => {
      if (!oldMap.has(r.issue)) oldMap.set(r.issue, []);
      oldMap.get(r.issue)!.push(r);
    });
    allResources = issues.flatMap((i) => byIssue.get(i.number) || oldMap.get(i.number) || []);
  } else {
    allResources = [...byIssue.values()].flat();
  }

  allResources.sort((a, b) => b.issue - a.issue);
  issues.forEach((i) => { i.count = allResources.filter((r) => r.issue === i.number).length; });

  const tagCounts: Record<string, number> = {};
  allResources.forEach((r) => r.tags.forEach((t) => { tagCounts[t] = (tagCounts[t] || 0) + 1; }));

  const dataset: Dataset = {
    generatedAt: report.generatedAt,
    latestIssue: Math.max(...issues.map((i) => i.number)),
    totalIssues: issues.length,
    totalResources: allResources.length,
    categories: config.categories,
    issues,
    resources: allResources,
    tagCounts,
  };

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, 'resources.json'), JSON.stringify(dataset));
  fs.writeFileSync(path.join(DATA_DIR, 'parse-report.json'), JSON.stringify(report, null, 2));
  state.generatedAt = report.generatedAt;
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));

  const size = (fs.statSync(path.join(DATA_DIR, 'resources.json')).size / 1024 / 1024).toFixed(2);
  console.log(`[done] ${issues.length} 期 / ${allResources.length} 条资源 / ${Object.keys(tagCounts).length} 个标签 / ${size} MB`);
  console.log(`[report] 失败条目 ${report.failedResources.length}，空期 ${report.emptyIssues.length}`);
  if (report.failedResources.length) console.log(report.failedResources.slice(0, 10));
  if (report.emptyIssues.length) console.log('[warn] 空期:', report.emptyIssues.slice(0, 20));
}

main().catch((e) => { console.error(e); process.exit(1); });
