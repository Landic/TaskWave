import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useMoveCard } from '@/features/board/api';
import { anchorFor } from '@/features/board/moves';
import { cardKeys } from '@/features/card/api';
import type { BoardDetail, Card } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { Select } from '@/shared/ui/Select';

interface MoveCardDialogProps {
  open: boolean;
  onClose: () => void;
  card: Card;
  board: BoardDetail;
}

/** "Move" action (FR-CRD-12): a list of the board and a position in it. */
export function MoveCardDialog({ open, onClose, card, board }: MoveCardDialogProps) {
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Move card">
      {/* Mounted per opening, so the form starts from the card's current place */}
      {open && <MoveForm card={card} board={board} onClose={onClose} />}
    </Modal>
  );
}

function MoveForm({ card, board, onClose }: Omit<MoveCardDialogProps, 'open'>) {
  const queryClient = useQueryClient();
  const move = useMoveCard(board.id);
  const [listId, setListId] = useState(card.list_id);
  const currentList = board.lists.find((list) => list.id === card.list_id);
  const [position, setPosition] = useState(() =>
    String(Math.max(0, currentList?.cards.findIndex((item) => item.id === card.id) ?? 0)),
  );

  const target = board.lists.find((list) => list.id === listId);
  const others = (target?.cards ?? []).filter((item) => item.id !== card.id);
  const positions = Array.from({ length: others.length + 1 }, (_, index) => ({
    value: String(index),
    label: String(index + 1),
  }));
  const index = Math.min(Number(position), others.length);

  const submit = () => {
    const ids = others.map((item) => item.id);
    ids.splice(index, 0, card.id);
    move.mutate(
      { cardId: card.id, listId, anchor: anchorFor(ids, index) },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: cardKeys.detail(card.id) });
          onClose();
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <Select
        label="List"
        value={listId}
        onChange={(event) => {
          setListId(event.target.value);
          setPosition('0');
        }}
        options={board.lists.map((list) => ({
          value: list.id,
          label: list.id === card.list_id ? `${list.title} (current)` : list.title,
        }))}
      />
      <Select
        label="Position"
        value={String(index)}
        onChange={(event) => setPosition(event.target.value)}
        options={positions}
      />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={submit} loading={move.isPending}>
          Move
        </Button>
      </div>
    </div>
  );
}
