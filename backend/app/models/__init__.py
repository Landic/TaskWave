"""SQLAlchemy-модели. Импорт всех модулей здесь нужен Alembic для автогенерации миграций."""

from app.core.db import Base

__all__ = ["Base"]
