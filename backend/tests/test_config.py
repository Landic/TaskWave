import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_cors_origins_parsed_from_comma_separated_string() -> None:
    settings = Settings(cors_origins="http://a.test, http://b.test,")  # type: ignore[arg-type]

    assert settings.cors_origins == ["http://a.test", "http://b.test"]


def test_prod_requires_strong_jwt_secret() -> None:
    with pytest.raises(ValidationError):
        Settings(app_env="prod")

    settings = Settings(app_env="prod", jwt_secret="x" * 40)
    assert settings.is_prod
