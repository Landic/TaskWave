from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.user import Email, Password, UserName, UserOut


class RegisterRequest(BaseModel):
    email: Email
    password: Password
    name: UserName
    remember_me: bool = True


class LoginRequest(BaseModel):
    email: Email
    password: str = Field(max_length=128)
    remember_me: bool = False


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105 — token type, not a secret
    expires_in: int = Field(description="Access token lifetime in seconds")
    user: UserOut
