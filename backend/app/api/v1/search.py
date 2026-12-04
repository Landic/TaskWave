import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, DbSession
from app.core.errors import AppError
from app.models import Priority
from app.schemas.search import DueFilter, SearchPage
from app.services import search as search_service

router = APIRouter(prefix="/search", tags=["search"])


@router.get(
    "",
    response_model=SearchPage,
    summary="Search cards by title and description on my boards",
)
async def search(
    user: CurrentUser,
    db: DbSession,
    q: Annotated[str, Query(min_length=1, max_length=200, description="Substring to find")],
    board_id: uuid.UUID | None = None,
    label_id: uuid.UUID | None = None,
    assignee_id: uuid.UUID | None = None,
    due: Annotated[list[DueFilter] | None, Query(description="Any of the options")] = None,
    priority: Annotated[list[Priority] | None, Query(description="Any of the options")] = None,
    tz: Annotated[str, Query(max_length=64, description="IANA zone for due filters")] = "UTC",
    cursor: str | None = None,
    limit: Annotated[int, Query(ge=1, le=search_service.MAX_LIMIT)] = search_service.DEFAULT_LIMIT,
) -> SearchPage:
    query = q.strip()
    if not query:
        raise AppError("Enter text to search", code="empty_query")
    return await search_service.search_cards(
        db,
        user,
        query,
        now=datetime.now(UTC),
        board_id=board_id,
        label_id=label_id,
        assignee_id=assignee_id,
        due=due,
        priority=priority,
        time_zone=tz,
        cursor=cursor,
        limit=limit,
    )
