"""Unit tests of the position arithmetic (100% coverage of services/ordering.py)."""

import random
import uuid

import pytest

from app.services.ordering import (
    GAP,
    MIN_GAP,
    AnchorError,
    insertion_index,
    place,
    position_between,
)


def ids(n: int) -> list[uuid.UUID]:
    return [uuid.uuid4() for _ in range(n)]


def test_position_between_empty_end_start_and_middle() -> None:
    assert position_between(None, None) == GAP
    assert position_between(2048, None) == 2048 + GAP
    assert position_between(None, 1024) == 512
    assert position_between(1024, 2048) == 1536


def test_position_between_too_close_neighbors() -> None:
    assert position_between(1.0, 1.0 + MIN_GAP) is None
    assert position_between(None, MIN_GAP) is None


def test_insertion_index() -> None:
    a, b, c = ids(3)
    siblings = [a, b, c]
    assert insertion_index(siblings) == 3
    assert insertion_index(siblings, after_id=a) == 1
    assert insertion_index(siblings, after_id=c) == 3
    assert insertion_index(siblings, before_id=a) == 0
    assert insertion_index(siblings, before_id=c) == 2
    # after_id wins over before_id
    assert insertion_index(siblings, after_id=a, before_id=c) == 1


@pytest.mark.parametrize("kwargs", [{"after_id": uuid.uuid4()}, {"before_id": uuid.uuid4()}])
def test_insertion_index_unknown_anchor(kwargs: dict[str, uuid.UUID]) -> None:
    with pytest.raises(AnchorError):
        insertion_index(ids(2), **kwargs)


def test_place_without_renumbering() -> None:
    a, b = ids(2)
    siblings = [(a, 1024.0), (b, 2048.0)]
    assert place([], 0).position == GAP
    assert place(siblings, 0).position == 512
    assert place(siblings, 1).position == 1536
    assert place(siblings, 2).position == 3072
    assert place(siblings, 1).renumbered == {}


def test_place_renumbers_when_the_gap_is_exhausted() -> None:
    a, b, c = ids(3)
    siblings = [(a, 1.0), (b, 1.0 + MIN_GAP), (c, 5.0)]

    placement = place(siblings, 1)

    assert placement.position == 2 * GAP
    assert placement.renumbered == {a: GAP, b: 3 * GAP, c: 4 * GAP}


def test_place_rejects_bad_index() -> None:
    with pytest.raises(IndexError):
        place([], 1)
    with pytest.raises(IndexError):
        place([], -1)


def test_random_inserts_keep_the_expected_order() -> None:
    """Many inserts at random places (including repeated halving) keep a strict order."""
    rng = random.Random(42)
    order: list[uuid.UUID] = []
    positions: dict[uuid.UUID, float] = {}
    renumbers = 0
    for _ in range(2000):
        siblings = [(item, positions[item]) for item in order]
        # Bias towards the front so the gap there is exhausted and renumbering happens
        index = 0 if rng.random() < 0.5 else rng.randint(0, len(order))
        item = uuid.uuid4()
        placement = place(siblings, index)
        if placement.renumbered:
            renumbers += 1
            positions.update(placement.renumbered)
        positions[item] = placement.position
        order.insert(index, item)
        assert sorted(order, key=positions.__getitem__) == order
    assert renumbers > 0
