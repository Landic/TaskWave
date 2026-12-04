import { SHORTCUTS, useHotkey } from '@/shared/lib/hotkeys';
import { Modal } from '@/shared/ui/Modal';
import { useShortcutsDialog } from '@/widgets/app-shell/shortcutsStore';

export function KeyboardShortcuts() {
  const open = useShortcutsDialog((state) => state.open);
  const setOpen = useShortcutsDialog((state) => state.setOpen);
  useHotkey('?', () => setOpen(true));

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="Keyboard shortcuts" size="sm">
      <dl className="divide-y divide-slate-100 dark:divide-ink-800">
        {SHORTCUTS.map((shortcut) => (
          <div key={shortcut.keys} className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-sm text-slate-700 dark:text-slate-200">{shortcut.description}</dt>
            <dd>
              <kbd className="inline-flex min-w-7 justify-center rounded-md border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:border-ink-600 dark:bg-ink-800 dark:text-slate-200">
                {shortcut.keys}
              </kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
