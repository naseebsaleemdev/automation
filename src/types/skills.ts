export type CliTarget = 'claude' | 'codex' | 'gemini' | 'cursor';

export interface SkillEntry {
  slug: string;
  name: string;
  description: string;
  category: string;
  tools: string[];
  model: string | null;
  userInvocable: boolean;
  lines: number;
  words: number;
  extraFiles: string[];
  githubUrl: string;
  rawUrl: string;
}

export interface CategorySummary {
  name: string;
  count: number;
}

export interface PluginEntry {
  name: string;
  displayName: string;
  version: string;
  description: string;
  keywords: string[];
  homepage: string;
  documentationUrl: string;
}

export interface SkillsCatalog {
  repo: {
    owner: string;
    name: string;
    url: string;
    license: string;
    standard: string;
    standardUrl: string;
    totalSkills: number;
    totalCategories: number;
    totalWithExtras: number;
  };
  categories: CategorySummary[];
  plugins: PluginEntry[];
  skills: SkillEntry[];
}
