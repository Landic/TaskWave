from typing import Annotated

from fastapi import APIRouter, File, UploadFile

from app.api.deps import CurrentUser, DbSession
from app.schemas.user import UserOut, UserUpdate
from app.services import avatars as avatar_service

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


@router.post(
    "/me/avatar",
    response_model=UserOut,
    summary="Upload a profile picture (PNG, JPEG, GIF or WebP up to 2 MB)",
    responses={413: {"description": "The file is too large"}, 415: {"description": "Type"}},
)
async def upload_avatar(
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File(description="The image (multipart field `file`)")],
) -> UserOut:
    return await avatar_service.upload(db, user, file)


@router.delete("/me/avatar", response_model=UserOut, summary="Remove the profile picture")
async def delete_avatar(user: CurrentUser, db: DbSession) -> UserOut:
    return await avatar_service.remove(db, user)
