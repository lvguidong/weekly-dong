export type View = 'home' | 'browse' | 'timeline' | 'starred' | 'later';

export interface UrlState {
  view: View;
  q: string;
  category: string;
  tag: string;
  year: string;
  issue: string;
  section: string;
  domain: string;
  density: 'comfortable' | 'compact';
}

export const defaultState: UrlState = {
  view: 'home', q: '', category: '', tag: '', year: '', issue: '', section: '', domain: '', density: 'comfortable',
};

export function readUrl(): UrlState {
  const p = new URLSearchParams(location.search);
  const view = p.get('view') as View;
  return {
    view: ['home', 'browse', 'timeline', 'starred', 'later'].includes(view) ? view : 'home',
    q: p.get('q') || '',
    category: p.get('category') || '',
    tag: p.get('tag') || '',
    year: p.get('year') || '',
    issue: p.get('issue') || '',
    section: p.get('section') || '',
    domain: p.get('domain') || '',
    density: p.get('density') === 'compact' ? 'compact' : 'comfortable',
  };
}

export function writeUrl(state: UrlState, replace = false) {
  const p = new URLSearchParams();
  (Object.keys(defaultState) as (keyof UrlState)[]).forEach((k) => {
    const v = state[k];
    if (v && v !== defaultState[k]) p.set(k, String(v));
  });
  const qs = p.toString();
  const url = location.pathname + (qs ? `?${qs}` : '') + location.hash;
  history[replace ? 'replaceState' : 'pushState']({}, '', url);
}
