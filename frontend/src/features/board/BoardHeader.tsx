import { Eye, Globe, Lock, Star, UserPlus } from 'lucide-react';
import { useState } from 'react';

import { BoardMenu, glassButton } from '@/features/board/BoardMenu';
import { useToggleFavorite, useUpdateBoard } from '@/features/boards/api';
import { InviteModal } from '@/features/workspaces/InviteModal';
import type { BoardDetail, Workspace } from '@/shared/api/types';
import { atLeast } from '@/shared/lib/roles';
import { AvatarGroup } from '@/shared/ui/Avatar';
import { InlineEdit } from '@/shared/ui/InlineEdit';

interface BoardHeaderProps {
  board: BoardDetail;
  signedIn: boolean;
  canEdit: boolean;
  /** Set for workspace members (board guests and visitors do not see the workspace) */
  workspace?: Workspace;
}

/** Board title, favorite, visibility, people and actions (mockup page 3). */
export function BoardHeader({ board, signedIn, canEdit, workspace }: BoardHeaderProps) {
  const toggleFavorite = useToggleFavorite();
  const update = useUpdateBoard();
  const [inviting, setInviting] = useState(false);
  const VisibilityIcon = board.is_public ? Globe : Lock;
  const canInvite = workspace !== undefined && atLeast(workspace.my_role, 'admin');

  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pt-4 pb-3 sm:gap-3 sm:px-6">
      <h1 className="mr-1 flex min-w-0 items-center text-xl font-bold sm:text-2xl">
        {board.can_manage && !board.is_archived ? (
          <InlineEdit
            value={board.title}
            label="Board title"
            onSave={(title) => update.mutate({ id: board.id, title })}
            className="h-10 hover:bg-white/15"
            inputClassName="h-10 w-64 max-w-full text-xl font-bold sm:text-2xl"
          />
        ) : (
          <span className="truncate">{board.title}</span>
        )}
      </h1>
      {signedIn && (
        <button
          type="button"
          aria-pressed={board.is_favorite}
          aria-label={board.is_favorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => toggleFavorite.mutate({ board, favorite: !board.is_favorite })}
          className={glassButton}
        >
          <Star
            className={board.is_favorite ? 'size-4 fill-amber-400 text-amber-400' : 'size-4'}
            aria-hidden="true"
          />
        </button>
      )}
      <span className={`${glassButton} pointer-events-none`}>
        <VisibilityIcon className="size-4" aria-hidden="true" />
        {board.is_public ? 'Public' : 'Private'}
      </span>
      {!canEdit && !board.is_archived && (
        <span className={`${glassButton} pointer-events-none`}>
          <Eye className="size-4" aria-hidden="true" />
          View only
        </span>
      )}
      <div className="ml-auto flex items-center gap-2">
        {board.members.length > 0 && (
          <div role="group" aria-label={`Board members: ${board.members.length}`}>
            <AvatarGroup
              users={board.members.map((member) => member.user)}
              max={4}
              className="hidden sm:flex"
            />
          </div>
        )}
        {canInvite && (
          <button type="button" onClick={() => setInviting(true)} className={glassButton}>
            <UserPlus className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Invite</span>
            <span className="sr-only sm:hidden">Invite to workspace</span>
          </button>
        )}
        {board.can_manage && <BoardMenu board={board} />}
      </div>
      {inviting && workspace && (
        <InviteModal workspace={workspace} onClose={() => setInviting(false)} />
      )}
    </div>
  );
}
