import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  FileCode2,
  Paperclip,
  RotateCcw,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { SkillEntry } from '../types/skills';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
}

interface AttachedFile {
  name: string;
  content: string;
  size: number;
}

interface SkillWorkspaceProps {
  skill: SkillEntry | null;
  allSkills: SkillEntry[];
  onSelectSkill: (skill: SkillEntry) => void;
  onInspectSpec: (skill: SkillEntry) => void;
  onClose: () => void;
}

function getStarterPrompts(skill: SkillEntry): string[] {
  const cat = skill.category.toLowerCase();
  if (cat.includes('engineering') || cat.includes('security') || skill.slug.includes('code') || skill.slug.includes('api')) {
    return [
      'Review this architecture or snippet and list concrete risks and fixes.',
      'Generate a complete, production-ready implementation plan for this module.',
    ];
  }
  if (cat.includes('sales') || cat.includes('marketing')) {
    return [
      'Create a high-converting draft tailored to a B2B SaaS product.',
      'Audit my current messaging and rewrite it with sharper positioning.',
    ];
  }
  if (cat.includes('cowork') || cat.includes('finance') || cat.includes('work tools')) {
    return [
      'Analyze the attached data or notes and produce a structured executive report.',
      'Identify gaps, risks, and action items with clear next steps.',
    ];
  }
  return [
    `Apply /${skill.slug} to my project brief and produce a complete output.`,
    `Walk me through the structured checklist and deliverables for /${skill.slug}.`,
  ];
}

export const SkillWorkspace: React.FC<SkillWorkspaceProps> = ({
  skill,
  allSkills,
  onSelectSkill,
  onInspectSpec,
  onClose,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [skillSwitcherQuery, setSkillSwitcherQuery] = useState('');
  const [showSwitcher, setShowSwitcher] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages([]);
    setError(null);
    setInput('');
    setAttachedFiles([]);
    setShowSwitcher(false);
    setSkillSwitcherQuery('');
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsStreaming(false);
  }, [skill?.slug]);

  useEffect(() => {
    if (!skill) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showSwitcher) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [skill, showSwitcher, onClose]);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  if (!skill) return null;

  const starterPrompts = getStarterPrompts(skill);

  const filteredSwitcherSkills = skillSwitcherQuery.trim()
    ? allSkills
        .filter(
          (s) =>
            s.slug.toLowerCase().includes(skillSwitcherQuery.toLowerCase()) ||
            s.description.toLowerCase().includes(skillSwitcherQuery.toLowerCase())
        )
        .slice(0, 8)
    : allSkills.slice(0, 8);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const nextFiles: AttachedFile[] = [];
    for (const file of files.slice(0, 4)) {
      if (file.size > 512 * 1024) {
        setError(`"${file.name}" exceeds the 512 KB text upload limit.`);
        continue;
      }
      const content = await file.text();
      nextFiles.push({ name: file.name, content, size: file.size });
    }
    setAttachedFiles((prev) => [...prev, ...nextFiles].slice(0, 4));
    e.target.value = '';
  };

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsStreaming(false);
  };

  const handleRunPrompt = async (promptText?: string, baseHistory?: ChatMessage[]) => {
    const trimmed = (promptText ?? input).trim();
    if (!trimmed || isStreaming) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const modelMsgId = `m-${Date.now()}`;
    const nextHistory = [...(baseHistory ?? messages), userMsg];

    setMessages([...nextHistory, { id: modelMsgId, role: 'model', text: '' }]);
    if (!promptText) setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch('/api/skills/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: skill.slug,
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          attachedFiles: attachedFiles.map((f) => ({ name: f.name, content: f.content })),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errJson = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Request failed (${response.status})`);
      }

      if (!response.body) {
        throw new Error('No response stream received from server.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const eventChunk of events) {
          const line = eventChunk
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!line) continue;

          const payload = JSON.parse(line.slice(6)) as {
            text?: string;
            done?: boolean;
            error?: string;
          };

          if (payload.error) {
            throw new Error(payload.error);
          }

          if (payload.text) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === modelMsgId ? { ...m, text: m.text + payload.text } : m
              )
            );
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Execution failed.';
        setError(msg);
        setMessages((prev) => prev.filter((m) => !(m.id === modelMsgId && !m.text)));
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleDownloadOutput = (text: string, index: number) => {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${skill.slug}-output-${index + 1}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden bg-white shadow-2xl sm:rounded-2xl sm:border sm:border-slate-200">
        {/* Top Workspace Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Live Skill Runner</span>
              <span aria-hidden="true">·</span>
              <span>{skill.category}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{skill.lines} lines loaded</span>
            </div>
            <div className="relative mt-1 flex items-center gap-3">
              <h2
                id="workspace-title"
                className="font-display truncate font-mono text-lg font-bold text-slate-900"
              >
                /{skill.slug}
              </h2>
              <button
                type="button"
                onClick={() => setShowSwitcher((v) => !v)}
                className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
              >
                Switch Skill
              </button>

              {showSwitcher && (
                <div className="absolute top-full left-0 z-20 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                  <input
                    type="text"
                    value={skillSwitcherQuery}
                    onChange={(e) => setSkillSwitcherQuery(e.target.value)}
                    placeholder="Jump to another skill..."
                    autoFocus
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  <div className="mt-2 max-h-64 space-y-0.5 overflow-y-auto">
                    {filteredSwitcherSkills.map((item) => (
                      <button
                        key={item.slug}
                        type="button"
                        onClick={() => {
                          onSelectSkill(item);
                          setShowSwitcher(false);
                        }}
                        className="flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-slate-100"
                      >
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          /{item.slug}
                        </span>
                        <span className="truncate text-[11px] text-slate-500">
                          {item.category}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onInspectSpec(skill)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              <span>View Spec</span>
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  handleStop();
                  setMessages([]);
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close workspace"
              className="rounded-lg border border-slate-200 p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Conversation / Execution Viewport */}
        <div className="flex-1 overflow-y-auto bg-[#F8FAFC] px-6 py-6">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-2xl py-6">
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="text-xs font-medium text-slate-500">Ready in Portal</div>
                <h3 className="font-display mt-1 text-lg font-bold text-slate-900">
                  Run /{skill.slug} directly on your input
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {skill.description}
                </p>

                <div className="mt-5 border-t border-slate-100 pt-4">
                  <div className="text-xs font-medium text-slate-500">
                    Try a quick prompt or paste your own content below
                  </div>
                  <div className="mt-2.5 space-y-2">
                    {starterPrompts.map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleRunPrompt(prompt)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/40 hover:text-slate-900"
                      >
                        <span>{prompt}</span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.map((msg, idx) => (
                <div
                  key={msg.id}
                  className={
                    msg.role === 'user'
                      ? 'ml-auto max-w-2xl rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed text-slate-900'
                      : 'rounded-xl border border-slate-200 bg-white p-6'
                  }
                >
                  {msg.role === 'user' ? (
                    <div className="whitespace-pre-wrap">{msg.text}</div>
                  ) : (
                    <div>
                      <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <span className="font-mono text-xs font-semibold text-slate-700">
                          /{skill.slug} output
                        </span>
                        {msg.text && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleCopyMessage(msg.id, msg.text)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              {copiedId === msg.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadOutput(msg.text, idx)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Save .md</span>
                            </button>
                          </div>
                        )}
                      </div>
                      {msg.text ? (
                        <MarkdownRenderer content={msg.text} />
                      ) : (
                        <div className="space-y-2.5 py-2">
                          <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
                          <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100" />
                          <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
              <div ref={scrollBottomRef} />
            </div>
          )}

          {error && (
            <div className="mx-auto mt-4 flex max-w-3xl items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <span>{error}</span>
              {messages.some((m) => m.role === 'user') && !isStreaming && (
                <button
                  type="button"
                  onClick={() => {
                    const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
                    if (lastUserIdx !== -1) {
                      const actualIdx = messages.length - 1 - lastUserIdx;
                      const lastUser = messages[actualIdx];
                      const priorHistory = messages.slice(0, actualIdx);
                      handleRunPrompt(lastUser.text, priorHistory);
                    }
                  }}
                  className="shrink-0 rounded-lg border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-800 transition-colors hover:bg-red-100"
                >
                  Retry
                </button>
              )}
            </div>
          )}
        </div>

        {/* Input & File Context Bar */}
        <div className="border-t border-slate-200 bg-white px-6 py-4">
          {attachedFiles.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {attachedFiles.map((file) => (
                <div
                  key={file.name}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
                >
                  <span className="font-mono font-medium">{file.name}</span>
                  <span className="tabular-nums text-slate-400">
                    ({Math.max(1, Math.round(file.size / 1024))} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachedFiles((prev) => prev.filter((f) => f.name !== file.name))
                    }
                    aria-label={`Remove ${file.name}`}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="relative flex-1">
              <textarea
                rows={3}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    handleRunPrompt();
                  }
                }}
                placeholder={`Paste your code, document, brief, or question for /${skill.slug} (Ctrl/Cmd + Enter to run)...`}
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".txt,.md,.json,.ts,.tsx,.js,.jsx,.py,.csv,.html,.css,.sql,.yaml,.yml,.log"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Paperclip className="h-4 w-4 text-slate-500" />
                <span>Attach File</span>
              </button>

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleRunPrompt()}
                  disabled={!input.trim()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Run Skill</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
