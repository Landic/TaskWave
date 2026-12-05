from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.user import Email, Password, UserName, UserOut


class RegisterRequest(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {"email": "anna@example.com", "password": "secret123", "name": "Anna Petrova"}
            ]
        }
    )

    email: Email
    password: Password
    name: UserName
    remember_me: bool = True


class LoginRequest(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {"email": "anna@example.com", "password": "secret123", "remember_me": True}
            ]
        }
    )

    email: Email
    password: str = Field(max_length=128)
    remember_me: bool = False


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105 — token type, not a secret
    expires_in: int = Field(description="Access token lifetime in seconds")
    user: UserOut
