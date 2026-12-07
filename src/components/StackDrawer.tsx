import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Play, Trash2, X } from 'lucide-react';
import { SkillEntry } from '../types/skills';

interface StackDrawerProps {
  open: boolean;
  onClose: () => void;
  selectedSlugs: string[];
  skillsBySlug: Map<string, SkillEntry>;
  onRemoveSlug: (slug: string) => void;
  onClearAll: () => void;
  onInspectSkill: (skill: SkillEntry) => void;
  onRunSkill: (skill: SkillEntry) => void;
}

export const StackDrawer: React.FC<StackDrawerProps> = ({
  open,
  onClose,
  selectedSlugs,
  skillsBySlug,
  onRemoveSlug,
  onClearAll,
  onInspectSkill,
  onRunSkill,
}) => {
  const [copiedList, setCopiedList] = useState(false);
  const [exporting, setExporting] = useState(false);

  const selectedSkills = useMemo(
    () => selectedSlugs.map((s) => skillsBySlug.get(s)).filter((s): s is SkillEntry => Boolean(s)),
    [selectedSlugs, skillsBySlug]
  );

  if (!open) return null;

  const handleCopySummary = async () => {
    if (selectedSkills.length === 0) return;
    const text = selectedSkills
      .map((s) => `/${s.slug} (${s.category}) — ${s.description}`)
      .join('\n');
    await navigator.clipboard.writeText(text);
    setCopiedList(true);
    setTimeout(() => setCopiedList(false), 1800);
  };

  const handleDownloadBundle = async () => {
    if (selectedSkills.length === 0 || exporting) return;
    setExporting(true);
    try {
      const sections = await Promise.all(
        selectedSkills.map(async (skill) => {
          const res = await fetch(`/skills/${skill.slug}.md`);
          const md = res.ok ? await res.text() : `# ${skill.slug}\n\n${skill.description}`;
          return `================================================================================\nSKILL: /${skill.slug}\nCATEGORY: ${skill.category}\n================================================================================\n\n${md}`;
        })
      );
      const blob = new Blob([sections.join('\n\n')], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `custom-skills-bundle.md`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stack-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <div className="text-xs font-medium text-slate-500">
              Saved Workspace Stack · <span className="tabular-nums">{selectedSkills.length} selected</span>
            </div>
            <h2 id="stack-drawer-title" className="font-display mt-1 text-xl font-bold tracking-tight text-slate-900">
              Custom Skill Stack
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Keep your go-to skills pinned in one place to launch immediately or export as a combined Markdown pack.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stack builder"
            className="rounded-lg border border-slate-200 p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {selectedSkills.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <h3 className="font-display text-base font-semibold text-slate-900">Your custom stack is empty</h3>
            <p className="mt-1.5 max-w-sm text-sm text-slate-600">
              Browse the catalog and click Stack on any skill to pin your favorite workflows here.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              Browse Skills
            </button>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadBundle}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{exporting ? 'Preparing...' : 'Download Bundle (.md)'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  {copiedList ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedList ? 'Copied List' : 'Copy Summary'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClearAll}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear Stack</span>
              </button>
            </div>

            <div className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {selectedSkills.map((skill) => (
                <div key={skill.slug} className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onInspectSkill(skill)}
                      className="font-mono text-sm font-semibold text-slate-900 hover:text-blue-700"
                    >
                      /{skill.slug}
                    </button>
                    <div className="truncate text-xs text-slate-500">
                      {skill.category} · <span className="tabular-nums">{skill.lines} lines</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRunSkill(skill)}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      <Play className="h-3 w-3" />
                      <span>Run</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSlug(skill.slug)}
                      aria-label={`Remove ${skill.slug}`}
                      className="rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
