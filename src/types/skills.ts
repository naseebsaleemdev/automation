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
}

export interface SkillsCatalog {
  repo: {
    standard: string;
    totalSkills: number;
    totalCategories: number;
    totalWithExtras: number;
  };
  categories: CategorySummary[];
  plugins: PluginEntry[];
  skills: SkillEntry[];
}
