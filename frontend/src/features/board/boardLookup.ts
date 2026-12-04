import { createContext, useContext } from 'react';

import type { Label, UserPublic } from '@/shared/api/types';

/** Board data that card tiles look up by id, and the way to open a card. */
export interface BoardLookup {
  labels: Map<string, Label>;
  people: Map<string, UserPublic>;
  /** Opens the card window (keeps the filters in the URL) */
  openCard: (cardId: string) => void;
}

export const BoardLookupContext = createContext<BoardLookup | null>(null);

export function useBoardLookup(): BoardLookup | null {
  return useContext(BoardLookupContext);
}
