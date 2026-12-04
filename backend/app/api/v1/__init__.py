from fastapi import APIRouter

from app.api.v1 import (
    attachments,
    auth,
    avatars,
    boards,
    cards,
    checklists,
    comments,
    invitations,
    labels,
    lists,
    notifications,
    search,
    users,
    workspaces,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(workspaces.router)
api_router.include_router(boards.router)
api_router.include_router(lists.router)
api_router.include_router(cards.router)
api_router.include_router(invitations.router)
api_router.include_router(labels.router)
api_router.include_router(checklists.router)
api_router.include_router(notifications.router)
api_router.include_router(comments.router)
api_router.include_router(attachments.router)
api_router.include_router(avatars.router)
api_router.include_router(search.router)
