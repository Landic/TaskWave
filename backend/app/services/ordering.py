"""Order of lists and cards (ARCHITECTURE.md §7, "position").

Positions are floats. A new item goes halfway between its neighbors, or GAP after the last one.
When two neighbors are too close to split, the whole sequence is renumbered (GAP, 2·GAP, …).
The client sends neighbors (before/after ids), never raw positions, so it cannot break the order.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field

GAP = 1024.0
# Below this distance between neighbors the sequence is renumbered
MIN_GAP = 1e-6


class AnchorError(ValueError):
    """The neighbor the client referred to is not in the sequence."""


@dataclass(frozen=True, slots=True)
class Placement:
    position: float
    # New positions of the other items when the sequence had to be renumbered
    renumbered: dict[uuid.UUID, float] = field(default_factory=dict)


def position_between(prev: float | None, next_: float | None) -> float | None:
    """Position strictly between two neighbors, or None when they are too close."""
    if next_ is None:
        return GAP if prev is None else prev + GAP
    low = 0.0 if prev is None else prev
    if next_ - low < MIN_GAP * 2:
        return None
    return (low + next_) / 2


def insertion_index(
    siblings: Sequence[uuid.UUID],
    *,
    before_id: uuid.UUID | None = None,
    after_id: uuid.UUID | None = None,
) -> int:
    """Index in `siblings` (ordered, without the moved item) where the item is inserted.

    `after_id` — the item that will directly precede it; `before_id` — the item that will directly
    follow it. `after_id` wins when both are given; neither means the end.
    """
    if after_id is not None:
        try:
            return siblings.index(after_id) + 1
        except ValueError as exc:
            raise AnchorError(str(after_id)) from exc
    if before_id is not None:
        try:
            return siblings.index(before_id)
        except ValueError as exc:
            raise AnchorError(str(before_id)) from exc
    return len(siblings)


def place(siblings: Sequence[tuple[uuid.UUID, float]], index: int) -> Placement:
    """Position for an item inserted at `index` of the ordered `siblings` (without the item)."""
    if not 0 <= index <= len(siblings):
        raise IndexError(index)
    prev = siblings[index - 1][1] if index > 0 else None
    next_ = siblings[index][1] if index < len(siblings) else None
    position = position_between(prev, next_)
    if position is not None:
        return Placement(position)
    renumbered = {item_id: GAP * (i + 1) for i, (item_id, _) in enumerate(siblings[:index])}
    renumbered.update(
        {item_id: GAP * (i + index + 2) for i, (item_id, _) in enumerate(siblings[index:])}
    )
    return Placement(GAP * (index + 1), renumbered)
