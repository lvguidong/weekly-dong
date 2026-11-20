import React, { useEffect } from 'react';
import type { CategoryDef, Resource } from '../types';

interface Props {
  resource: Resource | null;
  category?: CategoryDef;
  related: Resource[];
  starred: boolean;
  read: boolean;
  later: boolean;
  note: string;
  onClose: () => void;
  onStar: (id: string) => void;
  onRead: (id: string) => void;
  onLater: (id: string) => void;
  onNote: (id: string, note: string) => void;
  onOpenResource: (r: Resource) => void;
  onTagClick: (tag: string) => void;
  onIssueClick: (issue: number) => void;
}

export function DetailDrawer({
  resource: r, category, related, starred, read, later, note,
  onClose, onStar, onRead, onLater, onNote, onOpenResource, onTagClick, onIssueClick,
}: Props) {
  useEffect(() => {
    if (!r) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [r, onClose]);

  if (!r) return null;
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="资源详情">
        <div className="drawer-head">
          <span className="drawer-issue" onClick={() => onIssueClick(r.issue)} title="查看该期">第 {r.issue} 期 · {r.date}</span>
          <button className="icon-btn" onClick={onClose} aria-label="关闭详情">✕</button>
        </div>
        <div className="drawer-body">
          <div className="drawer-cat">
            <span className="cat-dot" style={{ background: category?.color }} />
            {category?.emoji} {category?.name} · {r.section}
          </div>
          <h2>{r.title}</h2>
          <p className="drawer-summary">{r.summary}</p>
          <div className="drawer-tags">
            {r.tags.map((t) => <button className="tag clickable" key={t} onClick={() => onTagClick(t)}>#{t}</button>)}
          </div>
          <div className="drawer-links">
            <a className="primary-link" href={r.url} target="_blank" rel="noopener noreferrer">访问资源 ↗</a>
            <a href={r.url} target="_blank" rel="noopener noreferrer" className="secondary-link">域名：{r.domain}</a>
            <a href={`https://github.com/ruanyf/weekly/blob/master/docs/issue-${r.issue}.md`} target="_blank" rel="noopener noreferrer" className="secondary-link">查看周刊原文 ↗</a>
          </div>
          <div className="drawer-actions">
            <button className={`action ${starred ? 'on' : ''}`} onClick={() => onStar(r.id)}>{starred ? '★ 已收藏' : '☆ 收藏'}</button>
            <button className={`action ${read ? 'on' : ''}`} onClick={() => onRead(r.id)}>{read ? '✓ 已读' : '○ 未读'}</button>
            <button className={`action ${later ? 'on' : ''}`} onClick={() => onLater(r.id)}>{later ? '⏱ 稍后' : '⏱ 稍后读'}</button>
          </div>
          <div className="drawer-note">
            <label htmlFor="note">个人备注（仅存本地）</label>
            <textarea id="note" value={note} onChange={(e) => onNote(r.id, e.target.value)} placeholder="记点什么…" rows={3} />
          </div>
          {related.length > 0 && (
            <div className="drawer-related">
              <h3>同期相关条目</h3>
              {related.map((x) => (
                <button key={x.id} className="related-item" onClick={() => onOpenResource(x)}>
                  <span className="related-title">{x.title}</span>
                  <span className="related-section">{x.section}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
