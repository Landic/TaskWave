import { Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import { Button } from '@/shared/ui/Button';
import { IconButton } from '@/shared/ui/IconButton';

interface ComposerProps {
  /** Text of the button that opens the composer */
  openLabel: string;
  fieldLabel: string;
  submitLabel: string;
  placeholder: string;
  maxLength: number;
  multiline?: boolean;
  onSubmit: (text: string) => void;
  className?: string;
  /** Opens the composer from outside whenever the number changes (the mobile "+" button) */
  openSignal?: number;
}

/** "+ Add card" / "+ Add list": stays open after adding so several items go in quickly. */
export function Composer({
  openLabel,
  fieldLabel,
  submitLabel,
  placeholder,
  maxLength,
  multiline = false,
  onSubmit,
  className,
  openSignal = 0,
}: ComposerProps) {
  const [open, setOpen] = useState(false);
  const [seenSignal, setSeenSignal] = useState(openSignal);
  if (openSignal !== seenSignal) {
    setSeenSignal(openSignal);
    setOpen(true);
  }
  const [text, setText] = useState('');
  const fieldRef = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const openButtonRef = useRef<HTMLButtonElement>(null);

  // The composer opens on the user's click, so moving focus into it is expected
  useEffect(() => {
    if (!open) return;
    fieldRef.current?.focus();
    fieldRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, seenSignal]);

  const close = () => {
    setOpen(false);
    setText('');
    requestAnimationFrame(() => openButtonRef.current?.focus());
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const value = text.trim();
    if (!value) return;
    onSubmit(value);
    setText('');
    fieldRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  if (!open) {
    return (
      <button
        ref={openButtonRef}
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-ink-700'
        }
      >
        <Plus className="size-4" aria-hidden="true" />
        {openLabel}
      </button>
    );
  }

  const fieldClass =
    'w-full resize-none rounded-lg border border-primary-500 bg-white px-3 py-2 text-sm text-slate-900 outline-none dark:bg-ink-800 dark:text-white';
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      {multiline ? (
        <textarea
          ref={fieldRef}
          aria-label={fieldLabel}
          rows={2}
          value={text}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className={fieldClass}
        />
      ) : (
        <input
          ref={fieldRef}
          aria-label={fieldLabel}
          value={text}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className={fieldClass}
        />
      )}
      <div className="flex items-center gap-1">
        <Button type="submit" size="sm" disabled={!text.trim()}>
          {submitLabel}
        </Button>
        <IconButton
          size="sm"
          label="Cancel"
          icon={<X className="size-4" aria-hidden="true" />}
          onClick={close}
        />
      </div>
    </form>
  );
}
