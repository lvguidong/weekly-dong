/**
 * 搜索性能基准：用真实 data/resources.json 测量 buildIndex / searchIds 延迟。
 * 运行：npx tsx scripts/bench-search.ts
 * 说明：V8 引擎计时，与浏览器端 JS 执行同一量级；排除浏览器虚拟时钟干扰。
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { buildIndex, searchIds, substringIds } from '../src/lib/search';
import type { Dataset } from '../src/types';

const dataset = JSON.parse(fs.readFileSync(path.resolve('data/resources.json'), 'utf8')) as Dataset;

function stats(arr: number[]) {
  const s = [...arr].sort((a, b) => a - b);
  return { min: s[0], p50: s[Math.floor(s.length * 0.5)], p95: s[Math.floor(s.length * 0.95)], max: s[s.length - 1] };
}
const fmt = (n: number) => n.toFixed(3);

let t = performance.now();
const mini = buildIndex(dataset.resources);
const buildMs = performance.now() - t;
console.log(`resources: ${dataset.totalResources}`);
console.log(`index build (one-time): ${fmt(buildMs)} ms`);

const queries = [
  'Rust', 'AI', 'Docker', '设计', '示意图', 'Python 教程',
  '机器学习', 'GitHub', 'react', '开源 数据库', '浏览器', '安全',
  'TCP', '命令行', 'nginx', '可视化', 'LLM', '苹果',
];
const all: number[] = [];
for (const q of queries) {
  for (let i = 0; i < 3; i++) searchIds(mini, q); // warmup
  const times: number[] = [];
  for (let i = 0; i < 30; i++) {
    const s = performance.now();
    searchIds(mini, q);
    times.push(performance.now() - s);
  }
  all.push(...times);
  const st = stats(times);
  console.log(`  ${q.padEnd(12)} p50=${fmt(st.p50)}ms p95=${fmt(st.p95)}ms max=${fmt(st.max)}ms`);
}
const o = stats(all);
console.log(`\nOVERALL (${all.length} queries): p50=${fmt(o.p50)}ms p95=${fmt(o.p95)}ms max=${fmt(o.max)}ms`);
console.log(o.p95 < 50 ? '✅ PASS: p95 < 50ms' : '❌ FAIL: p95 >= 50ms');

// 子串兜底（全量扫描最坏情况）
const sub: number[] = [];
for (let i = 0; i < 10; i++) {
  const s = performance.now();
  substringIds(dataset.resources, 'xyz-not-found-qqq');
  sub.push(performance.now() - s);
}
console.log(`substring fallback (miss, full scan ${dataset.totalResources}): p50=${fmt(stats(sub).p50)}ms p95=${fmt(stats(sub).p95)}ms`);
