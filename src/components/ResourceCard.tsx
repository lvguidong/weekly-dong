import React from 'react';
import type { CategoryDef, Resource } from '../types';
import { highlightText } from './Highlight';

interface Props {
  resource: Resource;
  category?: CategoryDef;
  query: string;
  compact: boolean;
  starred: boolean;
  read: boolean;
  later: boolean;
  onOpen: (r: Resource) => void;
  onStar: (id: string) => void;
  onRead: (id: string) => void;
}

export const ResourceCard = React.memo(function ResourceCard({
  resource: r, category, query, compact, starred, read, later, onOpen, onStar, onRead,
}: Props) {
  return (
    <article
      className={`card ${compact ? 'compact' : ''} ${read ? 'is-read' : ''}`}
      data-id={r.id}
      tabIndex={0}
      onClick={() => { onOpen(r); onRead(r.id); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); onOpen(r); onRead(r.id); }
        if (e.key.toLowerCase() === 's') { e.preventDefault(); onStar(r.id); }
      }}
      aria-label={`${r.title}，${category?.name || '其他'}，第 ${r.issue} 期`}
    >
      <div className="card-main">
        <div className="card-title-row">
          <a
            className="card-title"
            href={r.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title={r.title}
          >
            {highlightText(r.title, query)}
          </a>
          {starred && <span className="card-flag" title="已收藏">★</span>}
          {later && <span className="card-flag later" title="稍后阅读">⏱</span>}
        </div>
        {!compact && r.summary && r.summary !== r.title && (
          <p className="card-summary">{highlightText(r.summary, query)}</p>
        )}
        <div className="card-meta">
          <span className="cat-dot" style={{ background: category?.color || '#94a3b8' }} />
          <span className="cat-name">{category?.emoji} {category?.name || '其他'}</span>
          {r.tags.slice(0, compact ? 2 : 4).map((t) => (
            <span className="tag" key={t}>{highlightText(t, query)}</span>
          ))}
          <span className="meta-spacer" />
          <span className="domain">{highlightText(r.domain, query)}</span>
          <span className="issue-ref">#{r.issue}</span>
        </div>
      </div>
      <button
        className={`star-btn ${starred ? 'on' : ''}`}
        title={starred ? '取消收藏 (s)' : '收藏 (s)'}
        aria-label={starred ? '取消收藏' : '收藏'}
        onClick={(e) => { e.stopPropagation(); onStar(r.id); }}
      >{starred ? '★' : '☆'}</button>
    </article>
  );
});
