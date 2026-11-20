/**
 * 真实浏览器搜索性能基准：通过 CDP 连接 headless Chrome，在页面里用真实挂钟计时。
 * 前置：Chrome 以 --headless --remote-debugging-port=9222 启动，Vite dev server 运行中。
 * 运行：npx tsx scripts/bench-browser-cdp.ts
 */
export {};
const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json() as { type: string; webSocketDebuggerUrl: string }[];
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('no CDP page target');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise<void>((res, rej) => { ws.onopen = () => res(); ws.onerror = () => rej(new Error('ws error')); });

let id = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data as string);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)!;
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
};
function cdp(method: string, params: Record<string, unknown> = {}): Promise<any> {
  const n = ++id;
  return new Promise((resolve, reject) => { pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
}

await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Page.navigate', { url: 'http://127.0.0.1:5173/' });
// 等待页面加载
await new Promise((r) => setTimeout(r, 3000));

const expression = `
(async () => {
  // 从 Vite 模块图导入真实搜索实现
  const mod = await import('/src/lib/search.ts');
  const ds = await (await fetch('/data/resources.json')).json();
  const queries = ['Rust','AI','Docker','设计','示意图','Python 教程','机器学习','GitHub','react','开源 数据库','浏览器','安全','TCP','命令行','nginx','可视化','LLM','苹果'];
  const t0 = performance.now();
  const mini = mod.buildIndex(ds.resources);
  const buildMs = performance.now() - t0;
  const all = [];
  for (const q of queries) {
    for (let i=0;i<3;i++) mod.searchIds(mini,q);
    for (let i=0;i<30;i++) { const s=performance.now(); mod.searchIds(mini,q); all.push(performance.now()-s); }
  }
  all.sort((a,b)=>a-b);
  return {
    resourceCount: ds.totalResources,
    buildMs,
    n: all.length,
    p50: all[Math.floor(all.length*0.5)],
    p95: all[Math.floor(all.length*0.95)],
    max: all[all.length-1],
  };
})()
`;
const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
const r = result.result.value;
console.log('=== 真实浏览器（headless Chrome / V8）搜索性能 ===');
console.log(`资源数: ${r.resourceCount}`);
console.log(`索引构建（一次性）: ${r.buildMs.toFixed(2)} ms`);
console.log(`查询样本: ${r.n} 次`);
console.log(`p50: ${r.p50.toFixed(3)} ms`);
console.log(`p95: ${r.p95.toFixed(3)} ms`);
console.log(`max: ${r.max.toFixed(3)} ms`);
console.log(r.p95 < 50 ? '✅ PASS: 浏览器端搜索 p95 < 50ms' : '❌ FAIL: p95 >= 50ms');
ws.close();
