import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from app.core.security import validate_password_policy

Email = Annotated[EmailStr, AfterValidator(lambda v: v.lower())]
Password = Annotated[str, Field(max_length=128), AfterValidator(validate_password_policy)]
UserName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str
    avatar_url: str | None
    created_at: datetime


class UserUpdate(BaseModel):
    name: UserName | None = None


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: Password
