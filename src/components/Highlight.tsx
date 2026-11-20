import React from 'react';

export function highlightText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  // 分割查询词：空白分词，逐段高亮（大小写不敏感）
  const parts = q.split(/\s+/).filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!parts.length) return text;
  const re = new RegExp(`(${parts.join('|')})`, 'gi');
  return text.split(re).map((chunk, i) =>
    re.test(chunk) ? <mark key={i}>{chunk}</mark> : chunk
  );
}
