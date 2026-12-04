import { clsx } from 'clsx';
import { Globe, Lock, Plus, Star } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useToggleFavorite } from '@/features/boards/api';
import type { Board } from '@/shared/api/types';
import { backgroundStyle } from '@/shared/lib/boardBackground';

interface BoardTileProps {
  board: Board;
  /** Show the workspace name instead of the visibility (favorites, shared boards) */
  showWorkspace?: boolean;
}

function cardsLabel(count: number): string {
  return `${count} ${count === 1 ? 'card' : 'cards'}`;
}

export function BoardTile({ board, showWorkspace = false }: BoardTileProps) {
  const toggle = useToggleFavorite();
  const VisibilityIcon = board.is_public ? Globe : Lock;

  return (
    <div className="group relative h-28 rounded-xl text-white shadow-sm transition-shadow hover:shadow-md sm:h-32">
      <Link
        to={`/boards/${board.id}`}
        style={backgroundStyle(board.background)}
        className="flex h-full flex-col justify-between rounded-xl p-4 pr-12"
      >
        <span className="line-clamp-2 text-base font-semibold sm:text-lg">{board.title}</span>
        <span className="flex items-center gap-1.5 text-sm text-white/85">
          {showWorkspace ? (
            <span className="truncate">{board.workspace_name}</span>
          ) : (
            <>
              <VisibilityIcon className="size-3.5" aria-hidden="true" />
              {board.is_public ? 'Public' : 'Private'} · {cardsLabel(board.cards_count)}
            </>
          )}
          {board.online_count > 0 && (
            <span className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-black/20 px-2 py-0.5 text-xs font-medium text-white">
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {board.online_count} online
            </span>
          )}
        </span>
      </Link>
      <button
        type="button"
        aria-pressed={board.is_favorite}
        aria-label={`${board.is_favorite ? 'Remove from' : 'Add to'} favorites: ${board.title}`}
        onClick={() => toggle.mutate({ board, favorite: !board.is_favorite })}
        className={clsx(
          'absolute top-3 right-3 rounded-lg p-1.5 transition-opacity hover:bg-white/20',
          board.is_favorite
            ? 'opacity-100'
            : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100',
        )}
      >
        <Star
          className={clsx('size-5', board.is_favorite && 'fill-amber-400 text-amber-400')}
          aria-hidden="true"
        />
      </button>
    </div>
  );
}

export function CreateBoardTile({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-28 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-slate-600 transition-colors hover:border-primary-400 hover:text-primary-600 sm:h-32 dark:border-ink-600 dark:text-slate-400 dark:hover:border-primary-300 dark:hover:text-primary-300"
    >
      <Plus className="size-5" aria-hidden="true" />
      Create board
    </button>
  );
}

export function BoardGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {children}
    </div>
  );
}
