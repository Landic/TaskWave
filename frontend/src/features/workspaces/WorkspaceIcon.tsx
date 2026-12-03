import { clsx } from 'clsx';

const COLORS = [
  'bg-primary-600',
  'bg-orange-600',
  'bg-emerald-600',
  'bg-violet-600',
  'bg-teal-600',
  'bg-pink-600',
] as const;

function colorFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length] ?? COLORS[0];
}

interface WorkspaceIconProps {
  workspace: { id: string; name: string };
  size?: 'sm' | 'md';
  className?: string;
}

/** Colored letter tile that stands for a workspace (mockup pages 2–3). */
export function WorkspaceIcon({ workspace, size = 'md', className }: WorkspaceIconProps) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-lg font-bold text-white select-none',
        size === 'sm' ? 'size-7 text-sm' : 'size-9 text-base',
        colorFor(workspace.id),
        className,
      )}
    >
      {workspace.name.trim().charAt(0).toUpperCase() || 'W'}
    </span>
  );
}
