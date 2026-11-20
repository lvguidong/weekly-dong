import MiniSearch from 'minisearch';
import type { Resource } from '../types';

export interface SearchFieldWeights {
  title: number;
  tags: number;
  summary: number;
  domain: number;
  section: number;
}

/** 单例 Segmenter：原实现每个 CJK 片段都 new 一次，索引 15k 文档需 ~5s；复用后降到 ~1s。 */
const CJK_SEGMENTER = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new (Intl as typeof Intl & { Segmenter: new (l: string, o: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter('zh', { granularity: 'word' })
  : null;

/** 中文 2-gram + 英文/数字整词；Intl.Segmenter 可用时补充词切分，兼顾 substring 命中。 */
export function tokenize(text: string): string[] {
  const normalized = text.toLowerCase().replace(/[’']/g, '').trim();
  if (!normalized) return [];
  const tokens = new Set<string>();

  const latin = normalized.match(/[a-z0-9][a-z0-9.+#-]*/g) || [];
  latin.forEach((w) => {
    tokens.add(w);
    if (w.length > 2) tokens.add(w.replace(/[^a-z0-9]/g, ''));
  });

  const cjkRuns = normalized.match(/[\u3400-\u9fff]+/g) || [];
  for (const run of cjkRuns) {
    if (CJK_SEGMENTER) {
      for (const { segment } of CJK_SEGMENTER.segment(run)) {
        const t = segment.trim();
        if (t.length >= 2 && t.length <= 12) tokens.add(t);
      }
    }
    for (let i = 0; i < run.length - 1; i++) tokens.add(run.slice(i, i + 2));
    if (run.length <= 6) tokens.add(run);
  }
  return [...tokens];
}

export interface SearchableDoc {
  id: string;
  title: string;
  tags: string;
  summary: string;
  domain: string;
  section: string;
}

export function buildIndex(resources: Resource[]) {
  const mini = new MiniSearch<SearchableDoc>({
    fields: ['title', 'tags', 'summary', 'domain', 'section'],
    storeFields: ['id'],
    tokenize: tokenize,
    searchOptions: {
      boost: { title: 10, tags: 5, summary: 2, domain: 2, section: 1 },
      prefix: true,
      fuzzy: 0.2,
      combineWith: 'OR',
    },
  });
  mini.addAll(resources.map((r) => ({
    id: r.id, title: r.title, tags: r.tags.join(' '),
    summary: r.summary, domain: r.domain, section: r.section,
  })));
  return mini;
}

export function searchIds(mini: MiniSearch<SearchableDoc>, query: string, limit = 2000): Set<string> {
  if (!query.trim()) return new Set();
  const results = mini.search(query.trim(), { boost: { title: 10, tags: 5, summary: 2, domain: 2, section: 1 }, prefix: true, fuzzy: 0.2, combineWith: 'OR' });
  return new Set(results.slice(0, limit).map((r) => r.id));
}

/** 子串匹配兜底：MiniSearch 未命中时，用 literal includes 再补一轮（中文友好）。 */
export function substringIds(resources: Resource[], query: string, limit = 2000): Set<string> {
  const q = query.trim().toLowerCase();
  if (!q) return new Set();
  const out = new Set<string>();
  let n = 0;
  for (const r of resources) {
    if (n >= limit) break;
    if (`${r.title} ${r.summary} ${r.tags.join(' ')} ${r.domain}`.toLowerCase().includes(q)) {
      out.add(r.id); n++;
    }
  }
  return out;
}
