import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileText, FolderOpen, Play, Plus, X } from 'lucide-react';
import { SkillEntry } from '../types/skills';
import { MarkdownRenderer } from './MarkdownRenderer';

interface SkillInspectorProps {
  skill: SkillEntry | null;
  isInStack: boolean;
  onToggleStack: (slug: string) => void;
  onRunSkill: (skill: SkillEntry) => void;
  onClose: () => void;
}

export const SkillInspector: React.FC<SkillInspectorProps> = ({
  skill,
  isInStack,
  onToggleStack,
  onRunSkill,
  onClose,
}) => {
  const [rawContent, setRawContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [copiedMd, setCopiedMd] = useState(false);

  useEffect(() => {
    if (!skill) return;
    let active = true;
    setLoading(true);
    setError(null);

    fetch(`/skills/${skill.slug}.md`)
      .then((res) => {
        if (!res.ok) throw new Error(`Unable to load ${skill.slug}/SKILL.md`);
        return res.text();
      })
      .then((text) => {
        if (active) {
          setRawContent(text);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load skill specification');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [skill]);

  useEffect(() => {
    if (!skill) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [skill, onClose]);

  if (!skill) return null;

  const handleCopyMarkdown = async () => {
    if (!rawContent) return;
    await navigator.clipboard.writeText(rawContent);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
  };

  const handleDownloadMarkdown = () => {
    if (!rawContent) return;
    const blob = new Blob([rawContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${skill.slug}-SKILL.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspector-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-3xl flex-col border-l border-slate-200 bg-white shadow-2xl">
        {/* Top Inspector Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{skill.category}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{skill.lines} lines</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{skill.words.toLocaleString()} words</span>
              {skill.model && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Model: {skill.model}</span>
                </>
              )}
            </div>
            <h2 id="inspector-title" className="font-display mt-1.5 text-xl font-bold tracking-tight text-slate-900">
              /{skill.slug}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {skill.description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close skill inspector"
            className="shrink-0 rounded-lg border border-slate-200 p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Primary Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRunSkill(skill)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Run in Portal</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleStack(skill.slug)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                isInStack
                  ? 'border-blue-700 bg-blue-50 text-blue-800 hover:bg-blue-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isInStack ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{isInStack ? 'In Custom Stack' : 'Add to Stack'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyMarkdown}
              disabled={!rawContent}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
            >
              {copiedMd ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedMd ? 'Copied Markdown' : 'Copy Markdown'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              disabled={!rawContent}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
            </button>
          </div>
        </div>

        {/* View Toggle Toolbar */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-2.5">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode('rendered')}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === 'rendered'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rendered Guide
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === 'raw'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Raw SKILL.md
            </button>
          </div>
          <span className="font-mono text-xs text-slate-400">{skill.slug}/SKILL.md</span>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          {(skill.tools.length > 0 || skill.extraFiles.length > 0 || skill.userInvocable) && (
            <div className="mb-6 grid grid-cols-1 gap-4 border-b border-slate-200 pb-6 sm:grid-cols-2">
              {skill.tools.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-slate-500">Declared Tools</div>
                  <div className="mt-1 font-mono text-xs text-slate-800">
                    {skill.tools.join(' · ')}
                  </div>
                </div>
              )}
              {skill.userInvocable && (
                <div>
                  <div className="text-xs font-medium text-slate-500">Invocation</div>
                  <div className="mt-1 font-mono text-xs text-slate-800">
                    Slash command /{skill.slug}
                  </div>
                </div>
              )}
              {skill.extraFiles.length > 0 && (
                <div className="sm:col-span-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Included Supporting Files ({skill.extraFiles.length})</span>
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {skill.extraFiles.map((file) => (
                      <div
                        key={file}
                        className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-700"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">{file}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {loading && (
            <div className="space-y-3 py-4">
              <div className="h-6 w-2/3 animate-pulse rounded bg-slate-200" />
              <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100" />
              <div className="h-28 w-full animate-pulse rounded bg-slate-100" />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          {!loading && !error && rawContent && (
            viewMode === 'rendered' ? (
              <MarkdownRenderer content={rawContent} />
            ) : (
              <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
                <code>{rawContent}</code>
              </pre>
            )
          )}
        </div>
      </div>
    </div>
  );
};
