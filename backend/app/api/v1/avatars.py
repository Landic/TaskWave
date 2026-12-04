import uuid

from fastapi import APIRouter, Response

from app.services import avatars as avatar_service

router = APIRouter(prefix="/avatars", tags=["users"])


@router.get(
    "/{user_id}/{filename}",
    summary="A profile picture (public; the name is unguessable and changes on upload)",
    response_class=Response,
    responses={200: {"content": {"image/*": {}}}},
)
async def get_avatar(user_id: uuid.UUID, filename: str) -> Response:
    return avatar_service.serve(user_id, filename)
