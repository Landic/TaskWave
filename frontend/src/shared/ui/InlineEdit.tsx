import { clsx } from 'clsx';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

interface InlineEditProps {
  value: string;
  onSave: (value: string) => void;
  /** Accessible name of the text field; the button shows the value itself */
  label: string;
  maxLength?: number;
  /** Opened from outside (e.g. a "Rename" menu item) */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  /** Long values wrap onto several lines instead of being cut with an ellipsis */
  wrap?: boolean;
  className?: string;
  inputClassName?: string;
}

/** Text that turns into a field on click: Enter or blur saves, Esc cancels. */
export function InlineEdit({
  value,
  onSave,
  label,
  maxLength = 100,
  editing: controlled,
  onEditingChange,
  wrap = false,
  className,
  inputClassName,
}: InlineEditProps) {
  const [ownEditing, setOwnEditing] = useState(false);
  const editing = controlled ?? ownEditing;
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const setEditing = (next: boolean) => {
    setOwnEditing(next);
    onEditingChange?.(next);
  };

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const open = () => {
    setDraft(value);
    setEditing(true);
  };

  const finish = (save: boolean) => {
    const text = draft.trim();
    setEditing(false);
    if (save && text && text !== value) onSave(text);
    requestAnimationFrame(() => buttonRef.current?.focus());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        aria-label={label}
        value={draft}
        maxLength={maxLength}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => finish(true)}
        className={clsx(
          'min-w-0 rounded-md border border-primary-500 bg-white px-1.5 text-slate-900 outline-none dark:bg-ink-800 dark:text-white',
          inputClassName,
        )}
      />
    );
  }
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={open}
      title={`Edit ${label.toLowerCase()}`}
      className={clsx(
        'max-w-full min-w-0 rounded-md px-1.5 text-left hover:bg-black/10',
        wrap ? 'break-words whitespace-normal' : 'truncate',
        className,
      )}
    >
      {value}
    </button>
  );
}
