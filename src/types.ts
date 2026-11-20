export type CategoryId =
  | 'tools' | 'ai' | 'dev' | 'article' | 'book' | 'media' | 'industry' | 'other';

export interface Resource {
  id: string;
  title: string;
  url: string;
  summary: string;
  section: string;
  issue: number;
  date: string; // YYYY-MM-DD
  category: CategoryId;
  tags: string[];
  domain: string;
}

export interface Issue {
  number: number;
  title: string;
  date: string;
  url: string;
  count: number;
}

export interface CategoryDef {
  id: CategoryId;
  name: string;
  emoji: string;
  color: string;
}

export interface Dataset {
  generatedAt: string;
  latestIssue: number;
  totalIssues: number;
  totalResources: number;
  categories: CategoryDef[];
  issues: Issue[];
  resources: Resource[];
  tagCounts: Record<string, number>;
}

export interface ParseReport {
  generatedAt: string;
  totalIssues: number;
  parsedIssues: number;
  totalResources: number;
  failedResources: { issue: number; section: string; reason: string; raw: string }[];
  emptyIssues: number[];
  warnings: string[];
}
