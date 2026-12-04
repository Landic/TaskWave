import { useEffect, useRef, useState } from 'react';

import { useUpdateCard } from '@/features/card/api';
import type { Card } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { Markdown } from '@/shared/ui/Markdown';
import { Tabs } from '@/shared/ui/Tabs';

const MAX_LENGTH = 20000;

interface DescriptionProps {
  card: Card;
  canEdit: boolean;
}

/** Markdown description with "Write / Preview" while editing (FR-CRD-02). */
export function Description({ card, canEdit }: DescriptionProps) {
  const update = useUpdateCard(card);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.description);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && tab === 'write') textareaRef.current?.focus();
  }, [editing, tab]);

  const start = () => {
    setDraft(card.description);
    setTab('write');
    setEditing(true);
  };
  const save = () => {
    if (draft !== card.description) update.mutate({ description: draft });
    setEditing(false);
  };

  return (
    <section aria-labelledby="card-description-heading" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id="card-description-heading" className="text-base font-semibold">
          Description
        </h3>
        {canEdit && !editing && card.description && (
          <Button size="sm" variant="secondary" onClick={start}>
            Edit
          </Button>
        )}
      </div>

      {editing ? (
        <div className="flex flex-col gap-2">
          <Tabs
            label="Description editor"
            className="self-start"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'write', label: 'Write', panelId: 'description-panel' },
              { value: 'preview', label: 'Preview', panelId: 'description-panel' },
            ]}
          />
          <div id="description-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'write' ? (
              <textarea
                ref={textareaRef}
                aria-label="Description (Markdown)"
                value={draft}
                maxLength={MAX_LENGTH}
                rows={8}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save();
                  if (event.key === 'Escape') {
                    // Esc cancels the edit instead of closing the card
                    event.stopPropagation();
                    setEditing(false);
                  }
                }}
                placeholder="Add details. Markdown is supported: **bold**, lists, `code`, links."
                className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm dark:border-ink-600 dark:bg-ink-800"
              />
            ) : (
              <div className="min-h-32 rounded-lg border border-slate-200 p-3 dark:border-ink-700">
                {draft.trim() ? (
                  <Markdown>{draft}</Markdown>
                ) : (
                  <p className="text-sm text-slate-500">Nothing to preview</p>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={save} loading={update.isPending}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">
              Ctrl+Enter to save
            </span>
          </div>
        </div>
      ) : card.description ? (
        <Markdown>{card.description}</Markdown>
      ) : canEdit ? (
        <button
          type="button"
          onClick={start}
          className="min-h-16 rounded-lg bg-slate-100 px-3 py-2.5 text-left text-sm text-slate-500 hover:bg-slate-200 dark:bg-ink-800 dark:text-slate-400 dark:hover:bg-ink-700"
        >
          Add a more detailed description…
        </button>
      ) : (
        <p className="text-sm text-slate-500 dark:text-slate-400">No description</p>
      )}
    </section>
  );
}
