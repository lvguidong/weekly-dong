export interface PersonalState {
  starred: string[];
  read: string[];
  later: string[];
  notes: Record<string, string>;
}

const KEY = 'weekly-dong-personal-v1';

export function loadPersonal(): PersonalState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        starred: parsed.starred || [], read: parsed.read || [],
        later: parsed.later || [], notes: parsed.notes || {},
      };
    }
  } catch { /* 数据损坏则重置 */ }
  return { starred: [], read: [], later: [], notes: {} };
}

export function savePersonal(state: PersonalState) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 存储配额超限时忽略 */ }
}

export function toggleInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [id, ...list];
}
