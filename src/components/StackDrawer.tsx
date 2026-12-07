import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Trash2, X } from 'lucide-react';
import { CliTarget, SkillEntry } from '../types/skills';

interface StackDrawerProps {
  open: boolean;
  onClose: () => void;
  selectedSlugs: string[];
  skillsBySlug: Map<string, SkillEntry>;
  cliTarget: CliTarget;
  onCliTargetChange: (target: CliTarget) => void;
  onRemoveSlug: (slug: string) => void;
  onClearAll: () => void;
  onInspectSkill: (skill: SkillEntry) => void;
}

function getTargetDirectory(target: CliTarget): string {
  switch (target) {
    case 'claude':
      return '$HOME/.claude/skills';
    case 'codex':
      return '$HOME/.codex/skills';
    case 'gemini':
      return '$HOME/.gemini/skills';
    case 'cursor':
      return '.cursor/skills';
  }
}

export const StackDrawer: React.FC<StackDrawerProps> = ({
  open,
  onClose,
  selectedSlugs,
  skillsBySlug,
  cliTarget,
  onCliTargetChange,
  onRemoveSlug,
  onClearAll,
  onInspectSkill,
}) => {
  const [copiedScript, setCopiedScript] = useState(false);

  const selectedSkills = useMemo(
    () => selectedSlugs.map((s) => skillsBySlug.get(s)).filter((s): s is SkillEntry => Boolean(s)),
    [selectedSlugs, skillsBySlug]
  );

  const installScript = useMemo(() => {
    if (selectedSkills.length === 0) return '';
    const targetDir = getTargetDirectory(cliTarget);
    const lines = [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      '',
      `TARGET_DIR="${targetDir}"`,
      'TMP_DIR="$(mktemp -d)"',
      'trap \'rm -rf "$TMP_DIR"\' EXIT',
      '',
      'echo "Cloning OneWave-AI/claude-skills..."',
      'git clone --depth 1 --quiet https://github.com/OneWave-AI/claude-skills.git "$TMP_DIR/repo"',
      'mkdir -p "$TARGET_DIR"',
      '',
      ...selectedSkills.map(
        (skill) =>
          `cp -R "$TMP_DIR/repo/${skill.slug}" "$TARGET_DIR/${skill.slug}" && echo "Installed ${skill.slug}"`
      ),
      '',
      `echo "Done. Installed ${selectedSkills.length} skill(s) into $TARGET_DIR"`,
    ];
    return lines.join('\n');
  }, [selectedSkills, cliTarget]);

  if (!open) return null;

  const handleCopyScript = async () => {
    if (!installScript) return;
    await navigator.clipboard.writeText(installScript);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 1800);
  };

  const handleDownloadScript = () => {
    if (!installScript) return;
    const blob = new Blob([installScript], { type: 'text/x-shellscript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `install-${cliTarget}-skills.sh`;
    a.click();
    URL.revokeObjectURL(url);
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
              Custom Deployment Bundle · <span className="tabular-nums">{selectedSkills.length} selected</span>
            </div>
            <h2 id="stack-drawer-title" className="font-display mt-1 text-xl font-bold tracking-tight text-slate-900">
              Skill Stack Installer
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Generate a reproducible shell installer for only the skills you want to deploy locally.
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
              Browse the catalog and click Add to Stack on any skill to assemble a custom install bundle.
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
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                {(
                  [
                    { id: 'claude', label: 'Claude Code' },
                    { id: 'codex', label: 'Codex CLI' },
                    { id: 'gemini', label: 'Gemini CLI' },
                    { id: 'cursor', label: 'Cursor' },
                  ] as { id: CliTarget; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onCliTargetChange(tab.id)}
                    className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      cliTarget === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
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
                <div key={skill.slug} className="flex items-center justify-between gap-3 px-4 py-3">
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
                  <button
                    type="button"
                    onClick={() => onRemoveSlug(skill.slug)}
                    aria-label={`Remove ${skill.slug}`}
                    className="rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-6">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Generated Deployment Script
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    {copiedScript ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedScript ? 'Copied' : 'Copy Script'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadScript}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download .sh</span>
                  </button>
                </div>
              </div>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
                <code>{installScript}</code>
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
