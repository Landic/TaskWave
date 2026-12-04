import { useCallback, useEffect } from 'react';
import { Navigate, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';

import { useSessionStore } from '@/features/auth/sessionStore';
import { CardModal } from '@/features/card/CardModal';
import { useCard } from '@/features/card/api';
import { isApiError } from '@/shared/api/errors';
import type { BoardDetail } from '@/shared/api/types';
import { atLeast } from '@/shared/lib/roles';
import { EmptyState } from '@/shared/ui/EmptyState';
import { FullPageSpinner } from '@/shared/ui/Spinner';

/** What the board page hands to the card route through its <Outlet>. */
export interface BoardOutletContext {
  board: BoardDetail;
  signedIn: boolean;
}

/** /boards/:boardId/cards/:cardId — the card window over its board. */
export function CardModalRoute() {
  const { cardId = '' } = useParams();
  const { board, signedIn } = useOutletContext<BoardOutletContext>();
  const user = useSessionStore((state) => state.user);
  const navigate = useNavigate();
  const { search } = useLocation();
  const writable = signedIn && !board.is_archived;

  const close = useCallback(
    () => navigate({ pathname: `/boards/${board.id}`, search }),
    [navigate, board.id, search],
  );

  return (
    <CardModal
      cardId={cardId}
      board={board}
      canEdit={writable && atLeast(board.my_role, 'member')}
      canComment={writable && atLeast(board.my_role, 'member')}
      canModerate={writable && atLeast(board.my_role, 'admin')}
      user={user ?? undefined}
      onClose={close}
    />
  );
}

/** /cards/:cardId — a short link that finds the card's board. */
export function CardRedirect() {
  const { cardId = '' } = useParams();
  const status = useSessionStore((state) => state.status);
  // Wait for the session, so a signed-in user is not treated as a visitor
  const card = useCard(cardId, status !== 'unknown');

  useEffect(() => {
    document.title = 'Card · TaskWave';
  }, []);

  if (status === 'unknown' || card.isPending) return <FullPageSpinner />;
  if (card.isError) {
    const missing = isApiError(card.error) && card.error.status === 404;
    return (
      <EmptyState
        title={missing ? 'Card not found' : 'Could not open the card'}
        description={
          missing ? 'It was deleted or you do not have access to it.' : 'Try again in a moment.'
        }
      />
    );
  }
  return <Navigate replace to={`/boards/${card.data.board_id}/cards/${card.data.id}`} />;
}
