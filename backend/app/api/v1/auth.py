from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Request, Response, status

from app.api.deps import CurrentUser, DbSession
from app.core.config import get_settings
from app.core.errors import PermissionDeniedError
from app.core.rate_limit import RateLimiter, client_ip, get_rate_limiter, limit_by_ip
from app.models import User
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse
from app.schemas.user import PasswordChange, UserOut
from app.services import auth as auth_service
from app.services.auth import IssuedTokens

REFRESH_COOKIE_NAME = "tw_refresh"
REFRESH_COOKIE_PATH = "/api/v1/auth"

router = APIRouter(prefix="/auth", tags=["auth"])


def verify_origin(request: Request) -> None:
    """Cookie-based endpoints accept requests only from allowed origins (CSRF protection)."""
    origin = request.headers.get("origin")
    if origin is not None and origin not in get_settings().cors_origins:
        raise PermissionDeniedError("Request from a disallowed origin", code="invalid_origin")


RefreshCookie = Annotated[str | None, Cookie(alias=REFRESH_COOKIE_NAME, include_in_schema=False)]


def _token_response(response: Response, user: User, tokens: IssuedTokens) -> TokenResponse:
    settings = get_settings()
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=tokens.refresh_token,
        max_age=settings.refresh_token_ttl_days * 86400 if tokens.persistent else None,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        secure=settings.is_prod,
        samesite="strict",
    )
    response.headers["Cache-Control"] = "no-store"
    return TokenResponse(
        access_token=tokens.access_token,
        expires_in=settings.access_token_ttl_minutes * 60,
        user=UserOut.model_validate(user),
    )


def _clear_refresh_cookie(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        secure=settings.is_prod,
        samesite="strict",
    )


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register",
    dependencies=[Depends(limit_by_ip("register", limit=10, window_seconds=3600))],
)
async def register(
    payload: RegisterRequest, request: Request, response: Response, db: DbSession
) -> TokenResponse:
    user, tokens = await auth_service.register(
        db,
        email=payload.email,
        password=payload.password,
        name=payload.name,
        remember_me=payload.remember_me,
        user_agent=request.headers.get("user-agent"),
    )
    return _token_response(response, user, tokens)


@router.post(
    "/login",
    response_model=TokenResponse,
    summary="Sign in",
    description="After 5 failed attempts within 15 minutes for an email + IP pair, "
    "429 is returned. A 401 response contains `details.attempts_left`.",
)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: DbSession,
    limiter: RateLimiter = Depends(get_rate_limiter),
) -> TokenResponse:
    user, tokens = await auth_service.login(
        db,
        limiter,
        email=payload.email,
        password=payload.password,
        remember_me=payload.remember_me,
        ip=client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    return _token_response(response, user, tokens)


@router.post(
    "/refresh",
    response_model=TokenResponse,
    summary="Refresh the access token (rotates the refresh token cookie)",
    dependencies=[
        Depends(verify_origin),
        Depends(limit_by_ip("refresh", limit=60, window_seconds=60)),
    ],
)
async def refresh(
    request: Request, response: Response, db: DbSession, refresh_token: RefreshCookie = None
) -> TokenResponse:
    user, tokens = await auth_service.refresh(
        db, refresh_token, user_agent=request.headers.get("user-agent")
    )
    return _token_response(response, user, tokens)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Sign out (revokes the refresh token)",
    dependencies=[Depends(verify_origin)],
)
async def logout(response: Response, db: DbSession, refresh_token: RefreshCookie = None) -> None:
    await auth_service.logout(db, refresh_token)
    _clear_refresh_cookie(response)


@router.post(
    "/password",
    response_model=TokenResponse,
    summary="Change password",
    description="Ends all other sessions of the user and returns a new access token. "
    "The current session (refresh token cookie) is kept.",
    dependencies=[
        Depends(verify_origin),
        Depends(limit_by_ip("password", limit=10, window_seconds=900)),
    ],
)
async def change_password(
    payload: PasswordChange,
    user: CurrentUser,
    db: DbSession,
    refresh_token: RefreshCookie = None,
) -> TokenResponse:
    access_token = await auth_service.change_password(
        db,
        user,
        current_password=payload.current_password,
        new_password=payload.new_password,
        current_refresh_token=refresh_token,
    )
    return TokenResponse(
        access_token=access_token,
        expires_in=get_settings().access_token_ttl_minutes * 60,
        user=UserOut.model_validate(user),
    )
