from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession
from app.schemas.user import UserOut, UserUpdate

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me", response_model=UserOut, summary="Current user")
async def get_me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.patch("/me", response_model=UserOut, summary="Update profile")
async def update_me(payload: UserUpdate, user: CurrentUser, db: DbSession) -> UserOut:
    if payload.name is not None:
        user.name = payload.name
    await db.commit()
    return UserOut.model_validate(user)
