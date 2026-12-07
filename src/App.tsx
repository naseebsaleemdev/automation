import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  FileCode2,
  FolderGit2,
  Layers,
  Play,
  Plus,
  Search,
  X,
} from 'lucide-react';
import catalogRaw from './data/skills-catalog.json';
import { CliTarget, SkillEntry, SkillsCatalog } from './types/skills';
import { SkillInspector } from './components/SkillInspector';
import { SkillWorkspace } from './components/SkillWorkspace';
import { StackDrawer } from './components/StackDrawer';

const catalog = catalogRaw as SkillsCatalog;

const CLI_QUICK_COMMANDS: Record<CliTarget, { label: string; command: string; pathHint: string }> = {
  claude: {
    label: 'Claude Code',
    command: 'git clone https://github.com/OneWave-AI/claude-skills.git ~/.claude/skills',
    pathHint: '~/.claude/skills',
  },
  codex: {
    label: 'OpenAI Codex CLI',
    command: 'git clone https://github.com/OneWave-AI/claude-skills.git ~/.codex/skills',
    pathHint: '~/.codex/skills',
  },
  gemini: {
    label: 'Gemini CLI',
    command: 'git clone https://github.com/OneWave-AI/claude-skills.git ~/.gemini/skills',
    pathHint: '~/.gemini/skills',
  },
  cursor: {
    label: 'Cursor',
    command: 'git clone https://github.com/OneWave-AI/claude-skills.git .cursor/skills',
    pathHint: '.cursor/skills',
  },
};

const SKILL_SPEC_SAMPLE = `---
name: skill-name                 # required — kebab-case, matches the folder
description: What the skill does and when to use it.
tools: Read, Write, Bash, Agent  # optional — restrict tool access
model: inherit                   # optional — pin a session model
---

# Skill prompt instructions...`;

const QUICK_LAUNCH_SLUGS = ['code-review-pro', 'landing-page-copywriter', 'security-pentest-planner', 'cash-flow-forecaster'];

type SortMode = 'alpha' | 'lines' | 'scripted';

interface ScoutRecommendation {
  slug: string;
  reason: string;
}

export default function App() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('alpha');
  const [cliTarget, setCliTarget] = useState<CliTarget>('claude');
  const [inspectedSkill, setInspectedSkill] = useState<SkillEntry | null>(null);
  const [activeWorkspaceSkill, setActiveWorkspaceSkill] = useState<SkillEntry | null>(null);
  const [stackOpen, setStackOpen] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);

  const [goalInput, setGoalInput] = useState('');
  const [recommending, setRecommending] = useState(false);
  const [recommendError, setRecommendError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<ScoutRecommendation[]>([]);

  const [stackSlugs, setStackSlugs] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('onewave_skill_stack');
      return saved ? JSON.parse(saved) : ['agent-army', 'scout', 'code-review-pro'];
    } catch {
      return ['agent-army', 'scout', 'code-review-pro'];
    }
  });

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem('onewave_skill_stack', JSON.stringify(stackSlugs));
    } catch {
      // Ignore storage quota errors
    }
  }, [stackSlugs]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const skillsBySlug = useMemo(() => {
    const map = new Map<string, SkillEntry>();
    for (const s of catalog.skills) map.set(s.slug, s);
    return map;
  }, []);

  const stackSet = useMemo(() => new Set(stackSlugs), [stackSlugs]);

  const filteredSkills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = catalog.skills.filter((skill) => {
      if (selectedCategory === 'SCRIPTED') {
        if (skill.extraFiles.length === 0) return false;
      } else if (selectedCategory !== 'ALL') {
        if (skill.category !== selectedCategory) return false;
      }

      if (!q) return true;
      return (
        skill.slug.toLowerCase().includes(q) ||
        skill.name.toLowerCase().includes(q) ||
        skill.description.toLowerCase().includes(q) ||
        skill.category.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortMode === 'alpha') {
      sorted.sort((a, b) => a.slug.localeCompare(b.slug));
    } else if (sortMode === 'lines') {
      sorted.sort((a, b) => b.lines - a.lines);
    } else if (sortMode === 'scripted') {
      sorted.sort((a, b) => b.extraFiles.length - a.extraFiles.length || a.slug.localeCompare(b.slug));
    }
    return sorted;
  }, [searchQuery, selectedCategory, sortMode]);

  const visibleSkills = useMemo(() => {
    if (showAllRows || searchQuery.trim().length > 0 || selectedCategory !== 'ALL') {
      return filteredSkills;
    }
    return filteredSkills.slice(0, 36);
  }, [filteredSkills, showAllRows, searchQuery, selectedCategory]);

  const toggleStackSkill = (slug: string) => {
    setStackSlugs((prev) =>
      prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug]
    );
  };

  const handleOpenRunner = (skill?: SkillEntry) => {
    const fallback = skillsBySlug.get('code-review-pro') || catalog.skills[0];
    setInspectedSkill(null);
    setActiveWorkspaceSkill(skill || fallback);
  };

  const handleRecommendSkills = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = goalInput.trim();
    if (!trimmed || recommending) return;

    setRecommending(true);
    setRecommendError(null);

    try {
      const res = await fetch('/api/skills/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: trimmed }),
      });
      const data = (await res.json()) as {
        recommendations?: ScoutRecommendation[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to match skills.');
      }
      setRecommendations(data.recommendations || []);
    } catch (err) {
      setRecommendError(err instanceof Error ? err.message : 'Unable to find matching skills.');
    } finally {
      setRecommending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Top Bar Contract: Single row, 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            OneWave Skills
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#catalog"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-900"
            >
              Catalog
            </a>
            <a
              href="#plugins"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-900"
            >
              Plugins
            </a>
            <a
              href="#cli-setup"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-900"
            >
              CLI Setup
            </a>
            <a
              href="#skill-format"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-900"
            >
              Skill Format
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setStackOpen(true)}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Custom Stack</span>
              <span className="tabular-nums text-slate-300">({stackSlugs.length})</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-[1360px] px-6">
        {/* Hero Overview */}
        <section className="py-12 lg:py-16">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-between lg:col-span-7">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  OneWave-AI/claude-skills · All-in-One Portal · MIT License
                </div>
                <h1
                  className="font-display mt-3 max-w-2xl text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-[42px] lg:leading-[1.12]"
                  style={{ textWrap: 'balance' }}
                >
                  Run any of 230 agent skills directly inside this portal.
                </h1>
                <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
                  Everything under one roof—no terminal hopping required. Pick any skill from the
                  OneWave AI repository, attach files or paste context, and execute the full skill
                  prompt live right here, or export CLI bundles whenever you want.
                </p>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleOpenRunner()}
                  className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <Play className="h-4 w-4" />
                  <span>Open Skill Runner</span>
                </button>
                <a
                  href="#catalog"
                  className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <span>Browse All {catalog.repo.totalSkills} Skills</span>
                </a>
                <a
                  href={catalog.repo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-2 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
                >
                  <FolderGit2 className="h-4 w-4" />
                  <span>GitHub</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {/* Instant Task-to-Skill Launcher (Scout) */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-slate-900">
                    Scout Task Matcher
                  </span>
                  <span className="text-xs text-slate-500">Find &amp; run in 1 click</span>
                </div>

                <form onSubmit={handleRecommendSkills} className="mt-3 flex flex-col gap-2.5">
                  <textarea
                    rows={2}
                    value={goalInput}
                    onChange={(e) => setGoalInput(e.target.value)}
                    placeholder="Describe what you want to do (e.g., review my TypeScript code, audit a vendor quote, write a launch landing page)..."
                    className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500">
                      Matches across all {catalog.repo.totalSkills} skills
                    </span>
                    <button
                      type="submit"
                      disabled={!goalInput.trim() || recommending}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-45"
                    >
                      <span>{recommending ? 'Matching...' : 'Find Best Skills'}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </form>

                {recommendError && (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    {recommendError}
                  </div>
                )}

                {recommendations.length > 0 ? (
                  <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/70">
                    {recommendations.map((rec) => {
                      const matched = skillsBySlug.get(rec.slug);
                      if (!matched) return null;
                      return (
                        <div
                          key={rec.slug}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              /{rec.slug}
                            </div>
                            <div className="truncate text-xs text-slate-600">{rec.reason}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenRunner(matched)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-800"
                          >
                            <Play className="h-3 w-3" />
                            <span>Run</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-4 border-t border-slate-100 pt-3.5">
                    <div className="text-xs font-medium text-slate-500">Quick-launch popular skills</div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {QUICK_LAUNCH_SLUGS.map((slug) => {
                        const s = skillsBySlug.get(slug);
                        if (!s) return null;
                        return (
                          <button
                            key={slug}
                            type="button"
                            onClick={() => handleOpenRunner(s)}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left font-mono text-xs font-medium text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50/40"
                          >
                            <span className="truncate">/{slug}</span>
                            <Play className="h-3 w-3 shrink-0 text-blue-700" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Full-width 4-column Repository Metrics Strip */}
          <div className="mt-10 grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-6 py-5">
              <div className="text-xs font-medium text-slate-500">Runnable Skills</div>
              <div className="font-display mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {catalog.repo.totalSkills}
              </div>
            </div>
            <div className="px-6 py-5">
              <div className="text-xs font-medium text-slate-500">Domain Categories</div>
              <div className="font-display mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {catalog.repo.totalCategories}
              </div>
            </div>
            <div className="px-6 py-5">
              <div className="text-xs font-medium text-slate-500">With Scripts &amp; Refs</div>
              <div className="font-display mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {catalog.repo.totalWithExtras}
              </div>
            </div>
            <div className="px-6 py-5">
              <div className="text-xs font-medium text-slate-500">Official Plugins</div>
              <div className="font-display mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {catalog.plugins.length}
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Skills Catalog */}
        <section id="catalog" className="border-t border-slate-200 py-12">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            {/* Sidebar Navigation */}
            <aside className="w-full shrink-0 lg:sticky lg:top-24 lg:w-64">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="px-2.5 py-2 text-xs font-semibold text-slate-500">
                  Browse by Category
                </div>
                <div className="mt-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('ALL')}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                      selectedCategory === 'ALL'
                        ? 'bg-slate-900 font-medium text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate">All Skills</span>
                    <span
                      className={`tabular-nums text-xs ${
                        selectedCategory === 'ALL' ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {catalog.repo.totalSkills}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedCategory('SCRIPTED')}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                      selectedCategory === 'SCRIPTED'
                        ? 'bg-slate-900 font-medium text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate">With Scripts &amp; Refs</span>
                    <span
                      className={`tabular-nums text-xs ${
                        selectedCategory === 'SCRIPTED' ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {catalog.repo.totalWithExtras}
                    </span>
                  </button>

                  <div className="my-2 border-t border-slate-100" />

                  <div className="max-h-[420px] space-y-0.5 overflow-y-auto pr-0.5">
                    {catalog.categories.map((cat) => {
                      const active = selectedCategory === cat.name;
                      return (
                        <button
                          key={cat.name}
                          type="button"
                          onClick={() => setSelectedCategory(cat.name)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                            active
                              ? 'bg-blue-700 font-medium text-white'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <span className="truncate">{cat.name}</span>
                          <span
                            className={`shrink-0 tabular-nums text-xs ${
                              active ? 'text-blue-100' : 'text-slate-400'
                            }`}
                          >
                            {cat.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </aside>

            {/* Main Catalog Grid */}
            <div className="min-w-0 flex-1">
              {/* Search & Sort Controls */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search 230 skills by name, workflow, or domain (press /)"
                    aria-label="Search skills"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                    {(
                      [
                        { id: 'alpha', label: 'A–Z' },
                        { id: 'lines', label: 'Longest' },
                        { id: 'scripted', label: 'Scripted' },
                      ] as { id: SortMode; label: string }[]
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setSortMode(mode.id)}
                        className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          sortMode === mode.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Active Results Summary */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
                <div>
                  Showing{' '}
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {visibleSkills.length}
                  </span>{' '}
                  of{' '}
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {filteredSkills.length}
                  </span>{' '}
                  matching skills
                  {selectedCategory !== 'ALL' && (
                    <span>
                      {' '}
                      in{' '}
                      <strong className="font-medium text-slate-700">
                        {selectedCategory === 'SCRIPTED' ? 'With Scripts & Refs' : selectedCategory}
                      </strong>
                    </span>
                  )}
                </div>
                {(selectedCategory !== 'ALL' || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('ALL');
                      setSearchQuery('');
                    }}
                    className="font-medium text-blue-700 hover:text-blue-900"
                  >
                    Reset filters
                  </button>
                )}
              </div>

              {/* Empty State */}
              {filteredSkills.length === 0 ? (
                <div className="mt-4 rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    No matching skills found
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Try another keyword or clear your active category filter to view all{' '}
                    {catalog.repo.totalSkills} skills.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('ALL');
                    }}
                    className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Show All Skills
                  </button>
                </div>
              ) : (
                <>
                  <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                    {visibleSkills.map((skill) => {
                      const inStack = stackSet.has(skill.slug);
                      return (
                        <article
                          key={skill.slug}
                          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-3">
                              <button
                                type="button"
                                onClick={() => handleOpenRunner(skill)}
                                className="text-left font-mono text-base font-semibold tracking-tight text-slate-900 transition-colors hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                              >
                                /{skill.slug}
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleStackSkill(skill.slug)}
                                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                                  inStack
                                    ? 'border-blue-700 bg-blue-50 text-blue-800 hover:bg-blue-100'
                                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                                }`}
                              >
                                {inStack ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <Plus className="h-3 w-3" />
                                )}
                                <span>{inStack ? 'Added' : 'Stack'}</span>
                              </button>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                              <span>{skill.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{skill.lines} lines</span>
                              {skill.extraFiles.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums text-slate-700">
                                    {skill.extraFiles.length} bundled files
                                  </span>
                                </>
                              )}
                            </div>

                            <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-slate-600">
                              {skill.description}
                            </p>
                          </div>

                          <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
                            <button
                              type="button"
                              onClick={() => handleOpenRunner(skill)}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
                            >
                              <Play className="h-3 w-3" />
                              <span>Run Skill</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setInspectedSkill(skill)}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            >
                              <FileCode2 className="h-3.5 w-3.5" />
                              <span>Inspect Spec</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {!showAllRows &&
                    selectedCategory === 'ALL' &&
                    !searchQuery.trim() &&
                    filteredSkills.length > 36 && (
                      <div className="mt-8 flex justify-center">
                        <button
                          type="button"
                          onClick={() => setShowAllRows(true)}
                          className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50"
                        >
                          Load All {filteredSkills.length} Skills
                        </button>
                      </div>
                    )}
                </>
              )}
            </div>
          </div>
        </section>

        {/* Official Plugins Section */}
        <section id="plugins" className="border-t border-slate-200 py-14">
          <div className="max-w-2xl">
            <div className="text-xs font-medium text-slate-500">
              Claude Code Marketplace · .claude-plugin/marketplace.json
            </div>
            <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-slate-900">
              Featured Multi-Agent Plugins
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Packaged plugin bundles shipped directly inside the repository for orchestrating
              parallel agent armies and mapping multi-skill workflows.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            {catalog.plugins.map((plugin) => {
              const matchingSkill = skillsBySlug.get(plugin.name);
              return (
                <div
                  key={plugin.name}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-mono">plugins/{plugin.name}</span>
                      <span className="tabular-nums">v{plugin.version}</span>
                    </div>
                    <h3 className="font-display mt-2 text-lg font-bold text-slate-900">
                      {plugin.displayName}
                    </h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                      {plugin.description}
                    </p>
                    <div className="mt-4 text-xs leading-relaxed text-slate-500">
                      {plugin.keywords.slice(0, 5).join(' · ')}
                    </div>
                  </div>

                  <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    {matchingSkill ? (
                      <button
                        type="button"
                        onClick={() => handleOpenRunner(matchingSkill)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
                      >
                        <Play className="h-3 w-3" />
                        <span>Run /{plugin.name}</span>
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Plugin Bundle</span>
                    )}
                    <a
                      href={plugin.homepage}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      <span>Plugin Repo</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* CLI Setup & Skill Specification */}
        <section id="cli-setup" className="border-t border-slate-200 py-14">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                Optional Local CLI Setup
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Prefer running locally in your terminal? Clone the repository once into your agent
                directory to use all {catalog.repo.totalSkills} skills offline in Claude Code, Codex
                CLI, Gemini CLI, or Cursor.
              </p>

              <div className="mt-6 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {(Object.keys(CLI_QUICK_COMMANDS) as CliTarget[]).map((target) => {
                  const info = CLI_QUICK_COMMANDS[target];
                  return (
                    <div key={target} className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{info.label}</span>
                        <span className="font-mono text-xs text-slate-500">{info.pathHint}</span>
                      </div>
                      <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 px-3 py-2.5 font-mono text-xs text-slate-200">
                        <code>{info.command}</code>
                      </pre>
                    </div>
                  );
                })}
              </div>
            </div>

            <div id="skill-format" className="lg:col-span-6">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                SKILL.md Specification
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Skills stay self-contained and zero-dependency. Only{' '}
                <code className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-xs">name</code>{' '}
                and{' '}
                <code className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-xs">
                  description
                </code>{' '}
                in YAML frontmatter are required; the body acts as the system prompt.
              </p>

              <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-slate-100">
                <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2.5">
                  <span className="font-mono text-xs text-slate-400">skill-name/SKILL.md</span>
                  <a
                    href={catalog.repo.standardUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white"
                  >
                    <span>agentskills.io</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                </div>
                <pre className="overflow-x-auto p-5 font-mono text-xs leading-relaxed text-slate-200">
                  <code>{SKILL_SPEC_SAMPLE}</code>
                </pre>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1360px] flex-col items-start justify-between gap-4 px-6 py-8 text-xs text-slate-500 sm:flex-row sm:items-center">
          <div>
            OneWave AI Claude Skills · MIT License · {catalog.repo.totalSkills} Skills Indexed
          </div>
          <div className="flex items-center gap-6">
            <a
              href={catalog.repo.url}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900"
            >
              GitHub Repository
            </a>
            <a
              href={catalog.repo.standardUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900"
            >
              Agent Skills Standard
            </a>
            <a
              href="https://www.onewave-ai.com"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900"
            >
              OneWave AI
            </a>
          </div>
        </div>
      </footer>

      {/* Live In-Portal Skill Runner Workspace */}
      <SkillWorkspace
        skill={activeWorkspaceSkill}
        allSkills={catalog.skills}
        onSelectSkill={(s) => setActiveWorkspaceSkill(s)}
        onInspectSpec={(s) => {
          setActiveWorkspaceSkill(null);
          setInspectedSkill(s);
        }}
        onClose={() => setActiveWorkspaceSkill(null)}
      />

      {/* Skill Inspector Drawer */}
      <SkillInspector
        skill={inspectedSkill}
        cliTarget={cliTarget}
        onCliTargetChange={setCliTarget}
        isInStack={inspectedSkill ? stackSet.has(inspectedSkill.slug) : false}
        onToggleStack={toggleStackSkill}
        onRunSkill={handleOpenRunner}
        onClose={() => setInspectedSkill(null)}
      />

      {/* Custom Stack Installer Drawer */}
      <StackDrawer
        open={stackOpen}
        onClose={() => setStackOpen(false)}
        selectedSlugs={stackSlugs}
        skillsBySlug={skillsBySlug}
        cliTarget={cliTarget}
        onCliTargetChange={setCliTarget}
        onRemoveSlug={(slug) => setStackSlugs((prev) => prev.filter((item) => item !== slug))}
        onClearAll={() => setStackSlugs([])}
        onInspectSkill={(skill) => {
          setStackOpen(false);
          setInspectedSkill(skill);
        }}
      />
    </div>
  );
}
