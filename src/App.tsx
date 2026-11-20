import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CategoryDef, Dataset, Issue, Resource } from './types';
import { buildIndex, searchIds, substringIds } from './lib/search';
import { loadPersonal, savePersonal, toggleInList, type PersonalState } from './lib/storage';
import { defaultState, readUrl, writeUrl, type UrlState, type View } from './lib/urlState';
import { ResourceCard } from './components/ResourceCard';
import { DetailDrawer } from './components/DetailDrawer';

const PAGE_SIZE = 60;

function formatDate(iso: string) {
  const d = new Date(iso + 'T00:00:00');
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [loadError, setLoadError] = useState('');
  const [state, setState] = useState<UrlState>(() => readUrl());
  const [personal, setPersonal] = useState<PersonalState>(() => loadPersonal());
  const [searchDraft, setSearchDraft] = useState(() => readUrl().q);
  const [selected, setSelected] = useState<Resource | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const miniRef = useRef<ReturnType<typeof buildIndex> | null>(null);

  // 加载数据
  useEffect(() => {
    fetch(`./data/resources.json?t=${import.meta.env.BUILD_TIME || ''}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: Dataset) => setDataset(d))
      .catch((e) => setLoadError(String(e)));
  }, []);

  // 构建搜索索引（空闲时构建，避免阻塞首屏）
  useEffect(() => {
    if (!dataset) return;
    let cancelled = false;
    const id = requestIdleCallback
      ? requestIdleCallback(() => { if (!cancelled) miniRef.current = buildIndex(dataset.resources); })
      : window.setTimeout(() => { if (!cancelled) miniRef.current = buildIndex(dataset.resources); }, 50);
    return () => { cancelled = true; if (typeof id === 'number') cancelIdleCallback?.(id); else clearTimeout(id); };
  }, [dataset]);

  useEffect(() => savePersonal(personal), [personal]);

  // URL 同步（防抖）
  useEffect(() => {
    const t = setTimeout(() => writeUrl(state, true), 200);
    return () => clearTimeout(t);
  }, [state]);
  useEffect(() => {
    const onPop = () => { const s = readUrl(); setState(s); setSearchDraft(s.q); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const update = useCallback((patch: Partial<UrlState>) => {
    setState((s) => ({ ...s, ...patch }));
    setVisibleCount(PAGE_SIZE);
    setCursor(0);
  }, []);

  const setView = useCallback((view: View) => { update({ view }); setSidebarOpen(false); }, [update]);

  const toggleTheme = useCallback(() => {
    setDark((d) => {
      const next = !d;
      document.documentElement.classList.toggle('dark', next);
      localStorage.setItem('weekly-theme', next ? 'dark' : 'light');
      return next;
    });
  }, []);

  const catMap = useMemo(() => {
    const m = new Map<string, CategoryDef>();
    dataset?.categories.forEach((c) => m.set(c.id, c));
    return m;
  }, [dataset]);

  // 搜索 → 筛选（搜索与筛选联动，分层加权）
  const matchedIds = useMemo(() => {
    if (!dataset || !state.q.trim()) return null;
    let ids = miniRef.current ? searchIds(miniRef.current, state.q) : new Set<string>();
    if (!ids.size) ids = substringIds(dataset.resources, state.q);
    return ids;
  }, [dataset, state.q, miniRef.current]);

  const filtered = useMemo(() => {
    if (!dataset) return [];
    const { category, tag, year, issue, section, domain } = state;
    const starredSet = new Set(personal.starred);
    return dataset.resources.filter((r) => {
      if (matchedIds && !matchedIds.has(r.id)) return false;
      if (category && r.category !== category) return false;
      if (tag && !r.tags.includes(tag)) return false;
      if (year && !r.date.startsWith(year)) return false;
      if (issue && r.issue !== +issue) return false;
      if (section && r.section !== section) return false;
      if (domain && r.domain !== domain) return false;
      if (state.view === 'starred' && !starredSet.has(r.id)) return false;
      if (state.view === 'later' && !personal.later.includes(r.id)) return false;
      return true;
    });
  }, [dataset, state, personal.starred, personal.later, matchedIds]);

  const visible = filtered.slice(0, visibleCount);
  const latest = dataset?.issues[0];

  // 首页展示最新一期条目（若没有筛选条件）
  const showLatest = state.view === 'home' && !state.q && !state.category && !state.tag && !state.year && !state.issue;
  const homeItems = useMemo(() => {
    if (!showLatest || !latest) return [];
    return dataset!.resources.filter((r) => r.issue === latest.number).slice(0, 40);
  }, [showLatest, latest, dataset]);

  const years = useMemo(() => {
    if (!dataset) return [];
    const s = new Set(dataset.issues.map((i) => i.date.slice(0, 4)));
    return [...s].sort().reverse();
  }, [dataset]);
  const sections = useMemo(() => {
    if (!dataset) return [];
    const counts = new Map<string, number>();
    dataset.resources.forEach((r) => counts.set(r.section, (counts.get(r.section) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  }, [dataset]);
  const domains = useMemo(() => {
    if (!dataset) return [];
    const counts = new Map<string, number>();
    dataset.resources.forEach((r) => counts.set(r.domain, (counts.get(r.domain) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  }, [dataset]);

  const related = useMemo(() => {
    if (!selected || !dataset) return [];
    return dataset.resources.filter((r) => r.issue === selected.issue && r.id !== selected.id).slice(0, 8);
  }, [selected, dataset]);

  // 键盘快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
      if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault(); setCmdOpen(true); searchRef.current?.focus(); return;
      }
      if (e.key === 'Escape') { setCmdOpen(false); searchRef.current?.blur(); return; }
      if (typing) return;
      if ((e.key === 'j' || e.key === 'k') && !selected) {
        e.preventDefault();
        const next = Math.max(0, Math.min(visible.length - 1, cursor + (e.key === 'j' ? 1 : -1)));
        setCursor(next);
        const el = listRef.current?.querySelector(`[data-index="${next}"]`) as HTMLElement;
        el?.scrollIntoView({ block: 'nearest' });
        el?.focus();
      }
      if (e.key.toLowerCase() === 's' && selected) { e.preventDefault(); toggleStar(selected.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cursor, visible, selected]);

  const toggleStar = useCallback((id: string) => {
    setPersonal((p) => ({ ...p, starred: toggleInList(p.starred, id) }));
  }, []);
  const toggleRead = useCallback((id: string) => {
    setPersonal((p) => ({ ...p, read: p.read.includes(id) ? p.read : [id, ...p.read] }));
  }, []);
  const toggleLater = useCallback((id: string) => {
    setPersonal((p) => ({ ...p, later: toggleInList(p.later, id) }));
  }, []);
  const setNote = useCallback((id: string, note: string) => {
    setPersonal((p) => ({ ...p, notes: { ...p.notes, [id]: note } }));
  }, []);

  // 搜索防抖 → 写入 URL state
  useEffect(() => {
    const t = setTimeout(() => { if (searchDraft !== state.q) update({ q: searchDraft }); }, 180);
    return () => clearTimeout(t);
  }, [searchDraft, state.q, update]);

  const exportData = useCallback(() => {
    const blob = new Blob([JSON.stringify(personal, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `weekly-dong-personal-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(a.href);
  }, [personal]);
  const importData = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(String(reader.result));
        setPersonal({
          starred: d.starred || [], read: d.read || [], later: d.later || [], notes: d.notes || {},
        });
      } catch { alert('导入失败：JSON 格式不正确'); }
    };
    reader.readAsText(file);
  }, []);

  const activeFilters = [state.category, state.tag, state.year, state.issue, state.section, state.domain].filter(Boolean).length;
  const clearFilters = () => update({ category: '', tag: '', year: '', issue: '', section: '', domain: '', q: '' });

  const title: Record<View, string> = {
    home: '最新一期', browse: '全部资源', timeline: '期刊时间轴', starred: '我的收藏', later: '稍后阅读',
  };

  return (
    <div className="app-shell">
      {/* 顶栏 */}
      <header className="topbar">
        <button className="menu-btn" onClick={() => setSidebarOpen((o) => !o)} aria-label="切换导航">☰</button>
        <button className="brand" onClick={() => setView('home')}>
          <span className="brand-mark">W</span>
          <span>周刊资源工作台</span>
        </button>
        <div className={`searchbox ${cmdOpen ? 'focused' : ''}`}>
          <span className="search-icon">⌕</span>
          <input
            ref={searchRef}
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            onFocus={() => setCmdOpen(true)}
            onBlur={() => setTimeout(() => setCmdOpen(false), 150)}
            placeholder="搜索标题、标签、摘要、域名…  （/ 唤起）"
            aria-label="全局搜索"
          />
          {searchDraft && <button className="clear-q" onClick={() => { setSearchDraft(''); searchRef.current?.focus(); }} aria-label="清空搜索">✕</button>}
          <kbd>⌘K</kbd>
        </div>
        <button className="theme-btn" onClick={toggleTheme} title="切换深浅色" aria-label="切换主题">
          {dark ? '☀' : '☾'}
        </button>
      </header>

      <div className="layout">
        {/* 侧边导航 */}
        <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
          <nav className="nav-section">
            <button className={state.view === 'home' ? 'active' : ''} onClick={() => setView('home')}>⌂ 首页</button>
            <button className={state.view === 'browse' ? 'active' : ''} onClick={() => setView('browse')}>▦ 全部资源</button>
            <button className={state.view === 'timeline' ? 'active' : ''} onClick={() => setView('timeline')}>◷ 期刊时间轴</button>
            <button className={state.view === 'starred' ? 'active' : ''} onClick={() => setView('starred')}>★ 收藏 <span className="nav-count">{personal.starred.length}</span></button>
            <button className={state.view === 'later' ? 'active' : ''} onClick={() => setView('later')}>⏱ 稍后读 <span className="nav-count">{personal.later.length}</span></button>
          </nav>

          <div className="nav-section">
            <h4>主分类</h4>
            <button className={!state.category ? 'active' : ''} onClick={() => update({ category: '', view: 'browse' })}>全部 <span className="nav-count">{dataset?.totalResources ?? 0}</span></button>
            {dataset?.categories.map((c) => (
              <button key={c.id} className={state.category === c.id ? 'active' : ''} onClick={() => update({ category: c.id, view: 'browse' })}>
                <span className="cat-dot" style={{ background: c.color }} /> {c.emoji} {c.name}
                <span className="nav-count">{dataset.resources.filter((r) => r.category === c.id).length}</span>
              </button>
            ))}
          </div>

          <div className="nav-section">
            <h4>热门标签</h4>
            <div className="tag-cloud">
              {dataset && Object.entries(dataset.tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([t, n]) => (
                <button key={t} className={`tag ${state.tag === t ? 'selected' : ''}`} onClick={() => update({ tag: state.tag === t ? '' : t, view: 'browse' })} title={`${n} 条`}>
                  {t} <small>{n}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="nav-section personal-tools">
            <h4>数据</h4>
            <button onClick={exportData}>⇩ 导出个人数据</button>
            <label className="import-label">⇧ 导入个人数据<input type="file" accept="application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) importData(f); e.target.value = ''; }} /></label>
          </div>
        </aside>

        {/* 主内容 */}
        <main className="main">
          {loadError && <div className="error-banner">数据加载失败：{loadError}。请先运行 <code>npm run parse</code> 生成 data/resources.json。</div>}
          {!dataset && !loadError && <div className="skeleton"><div className="sk-line" /><div className="sk-line" /><div className="sk-line" /></div>}

          {dataset && (
            <>
              <div className="content-head">
                <div>
                  <h1>{state.q ? `“${state.q}” 的搜索结果` : title[state.view]}</h1>
                  <p className="subhead">
                    {showLatest && latest ? (
                      <>第 {latest.number} 期 · {latest.title} · {formatDate(latest.date)} · {latest.count} 条　<span className="sync-dot" /> 数据更新于 {formatDate(dataset.generatedAt.slice(0, 10))}</>
                    ) : (
                      <>{filtered.length} 条结果{activeFilters > 0 && ` · ${activeFilters} 个筛选条件`}　<span className="sync-dot" /> 共 {dataset.totalIssues} 期 / {dataset.totalResources} 条</>
                    )}
                  </p>
                </div>
                <div className="head-actions">
                  <button className={`density-btn ${state.density === 'compact' ? 'active' : ''}`} onClick={() => update({ density: state.density === 'compact' ? 'comfortable' : 'compact' })} title="切换密度">
                    {state.density === 'compact' ? '☰ 紧凑' : '☷ 舒适'}
                  </button>
                  {(activeFilters > 0 || state.q) && <button className="clear-btn" onClick={clearFilters}>清除筛选</button>}
                </div>
              </div>

              {/* 组合筛选栏 */}
              {(state.view !== 'home' || activeFilters > 0) && (
                <div className="filterbar">
                  <select value={state.year} onChange={(e) => update({ year: e.target.value })} aria-label="按年份筛选">
                    <option value="">全部年份</option>
                    {years.map((y) => <option key={y} value={y}>{y} 年</option>)}
                  </select>
                  <select value={state.category} onChange={(e) => update({ category: e.target.value })} aria-label="按分类筛选">
                    <option value="">全部分类</option>
                    {dataset.categories.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
                  </select>
                  <select value={state.section} onChange={(e) => update({ section: e.target.value })} aria-label="按栏目筛选">
                    <option value="">全部栏目</option>
                    {sections.map(([s, n]) => <option key={s} value={s}>{s} ({n})</option>)}
                  </select>
                  <select value={state.domain} onChange={(e) => update({ domain: e.target.value })} aria-label="按域名筛选">
                    <option value="">全部域名</option>
                    {domains.map(([d, n]) => <option key={d} value={d}>{d} ({n})</option>)}
                  </select>
                  <input className="issue-input" value={state.issue} onChange={(e) => update({ issue: e.target.value.replace(/\D/g, '') })} placeholder="期号，如 415" aria-label="按期号筛选" />
                </div>
              )}

              {state.view === 'timeline' ? (
                <Timeline
                  issues={dataset.issues}
                  onSelect={(i) => update({ view: 'browse', issue: String(i) })}
                  selectedIssue={state.issue}
                />
              ) : (
                <>
                  {/* 分类入口（首页） */}
                  {showLatest && (
                    <div className="category-grid">
                      {dataset.categories.map((c) => (
                        <button key={c.id} className="category-tile" onClick={() => update({ category: c.id, view: 'browse' })}>
                          <span className="tile-emoji">{c.emoji}</span>
                          <span className="tile-name">{c.name}</span>
                          <span className="tile-count">{dataset.resources.filter((r) => r.category === c.id).length} 条</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {showLatest && latest && (
                    <div className="section-head">
                      <h2>第 {latest.number} 期 · {latest.title}</h2>
                      <a href={latest.url} target="_blank" rel="noopener noreferrer">查看原文 ↗</a>
                    </div>
                  )}

                  <div className={`card-list ${state.density}`} ref={listRef}>
                    {(showLatest ? homeItems : visible).map((r, idx) => (
                      <div className="card-wrap" data-index={idx} key={r.id}>
                        <ResourceCard
                          resource={r}
                          category={catMap.get(r.category)}
                          query={state.q}
                          compact={state.density === 'compact'}
                          starred={personal.starred.includes(r.id)}
                          read={personal.read.includes(r.id)}
                          later={personal.later.includes(r.id)}
                          onOpen={setSelected}
                          onStar={toggleStar}
                          onRead={toggleRead}
                        />
                      </div>
                    ))}
                  </div>

                  {!showLatest && filtered.length === 0 && (
                    <div className="empty-state">
                      <div className="empty-icon">⌕</div>
                      <h3>没有找到相关资源</h3>
                      <p>试试更短的关键词，或清除部分筛选条件。</p>
                      <div className="suggestions">
                        {['AI', 'Rust', 'Docker', '设计', '示意图'].map((s) => (
                          <button key={s} onClick={() => { setSearchDraft(s); update({ q: s }); }}>{s}</button>
                        ))}
                      </div>
                      <a href={`https://github.com/ruanyf/weekly/search?q=${encodeURIComponent(state.q)}&type=code`} target="_blank" rel="noopener noreferrer">去 GitHub 搜索原文 ↗</a>
                    </div>
                  )}

                  {!showLatest && filtered.length > visibleCount && (
                    <button className="load-more" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>
                      加载更多（已显示 {visibleCount} / {filtered.length}）
                    </button>
                  )}
                </>
              )}
            </>
          )}

          <footer className="footer">
            <span>数据来源：<a href="https://github.com/ruanyf/weekly" target="_blank" rel="noopener noreferrer">阮一峰 · 科技爱好者周刊</a></span>
            {dataset && <span>更新于 {new Date(dataset.generatedAt).toLocaleString('zh-CN')} · 共 {dataset.totalIssues} 期 / {dataset.totalResources} 条</span>}
            <span>个人使用 · 仅供检索，内容版权归原作者</span>
          </footer>
        </main>
      </div>

      <DetailDrawer
        resource={selected}
        category={selected ? catMap.get(selected.category) : undefined}
        related={related}
        starred={selected ? personal.starred.includes(selected.id) : false}
        read={selected ? personal.read.includes(selected.id) : false}
        later={selected ? personal.later.includes(selected.id) : false}
        note={selected ? (personal.notes[selected.id] || '') : ''}
        onClose={() => setSelected(null)}
        onStar={toggleStar}
        onRead={toggleRead}
        onLater={toggleLater}
        onNote={setNote}
        onOpenResource={setSelected}
        onTagClick={(tag) => { update({ tag, view: 'browse' }); setSelected(null); }}
        onIssueClick={(issue) => { update({ issue: String(issue), view: 'browse' }); setSelected(null); }}
      />
    </div>
  );
}

function Timeline({ issues, onSelect, selectedIssue }: { issues: Issue[]; onSelect: (n: number) => void; selectedIssue: string }) {
  const groups = useMemo(() => {
    const m = new Map<string, Issue[]>();
    issues.forEach((i) => {
      const k = i.date.slice(0, 7);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(i);
    });
    return [...m.entries()];
  }, [issues]);
  return (
    <div className="timeline">
      {groups.map(([month, items]) => (
        <section key={month} className="timeline-group">
          <h3>{month.replace('-', ' 年 ')} 月</h3>
          <div className="timeline-issues">
            {items.map((i) => (
              <button key={i.number} className={`timeline-issue ${selectedIssue === String(i.number) ? 'active' : ''}`} onClick={() => onSelect(i.number)}>
                <span className="issue-num">#{i.number}</span>
                <span className="issue-title">{i.title}</span>
                <span className="issue-count">{i.count} 条</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export default App;
