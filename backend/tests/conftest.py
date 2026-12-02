"""Общие фикстуры тестов.

Тесты работают с реальными PostgreSQL и Redis (см. docker compose):
- БД `taskwave_test` создаётся автоматически и мигрируется один раз за сессию;
- каждый тест выполняется в транзакции, которая откатывается (commit внутри кода = savepoint);
- Redis — отдельная логическая БД (15), очищается после каждого теста.
"""

import os
from collections.abc import AsyncIterator

# Настройки окружения должны быть заданы до импорта приложения.
os.environ["APP_ENV"] = "test"
os.environ.setdefault(
    "TEST_DATABASE_URL", "postgresql+asyncpg://taskwave:taskwave@localhost:5440/taskwave_test"
)
os.environ.setdefault("TEST_REDIS_URL", "redis://localhost:6380/15")
os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"]
os.environ["REDIS_URL"] = os.environ["TEST_REDIS_URL"]

import asyncpg
import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from redis.asyncio import Redis
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.db import get_db
from app.core.redis import get_redis
from app.main import create_app

TEST_DATABASE_URL = os.environ["TEST_DATABASE_URL"]
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


async def _ensure_database_exists() -> None:
    url = make_url(TEST_DATABASE_URL)
    conn = await asyncpg.connect(
        user=url.username,
        password=url.password,
        host=url.host,
        port=url.port or 5432,
        database="postgres",
    )
    try:
        exists = await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", url.database)
        if not exists:
            await conn.execute(f'CREATE DATABASE "{url.database}"')
    finally:
        await conn.close()


@pytest.fixture(scope="session")
async def _database() -> None:
    await _ensure_database_exists()


@pytest.fixture(scope="session")
def _migrated(_database: None) -> None:
    cfg = Config(os.path.join(BACKEND_DIR, "alembic.ini"))
    cfg.attributes["database_url"] = TEST_DATABASE_URL
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")


@pytest.fixture(scope="session")
async def engine(_migrated: None) -> AsyncIterator[AsyncEngine]:
    eng = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    yield eng
    await eng.dispose()


@pytest.fixture
async def db(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with engine.connect() as conn:
        trans = await conn.begin()
        session = AsyncSession(
            bind=conn, expire_on_commit=False, join_transaction_mode="create_savepoint"
        )
        try:
            yield session
        finally:
            await session.close()
            await trans.rollback()


@pytest.fixture
async def redis() -> AsyncIterator[Redis]:
    client = Redis.from_url(os.environ["TEST_REDIS_URL"], decode_responses=True)
    await client.flushdb()
    yield client
    await client.flushdb()
    await client.aclose()


@pytest.fixture
def app(db: AsyncSession, redis: Redis) -> FastAPI:
    application = create_app()

    async def _get_db() -> AsyncIterator[AsyncSession]:
        yield db

    application.dependency_overrides[get_db] = _get_db
    application.dependency_overrides[get_redis] = lambda: redis
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac
