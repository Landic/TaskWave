"""Shared test fixtures.

Tests run against real PostgreSQL and Redis (see docker compose):
- the `taskwave_test` database is created automatically and migrated once per session;
- each test runs inside a transaction that is rolled back (a commit in code = a savepoint);
- Redis uses a separate logical DB (15) that is flushed after every test.
"""

import os
import tempfile
from collections.abc import AsyncIterator, Callable, Iterator, Sequence

# Environment settings must be set before the application is imported.
os.environ["APP_ENV"] = "test"
os.environ["BCRYPT_ROUNDS"] = "4"
os.environ.setdefault(
    "TEST_DATABASE_URL", "postgresql+asyncpg://taskwave:taskwave@localhost:5440/taskwave_test"
)
os.environ.setdefault("TEST_REDIS_URL", "redis://localhost:6380/15")
os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"]
os.environ["REDIS_URL"] = os.environ["TEST_REDIS_URL"]
# Uploaded files of the test run (the directory is removed by the OS temp cleanup)
os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="taskwave-uploads-")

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
from app.core.events import DomainEvent, publish_committed, set_publisher
from app.core.jobs import Job, enqueue_committed, set_enqueuer
from app.core.redis import get_redis
from app.main import create_app
from app.storage.cleanup import delete_committed_files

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
        await publish_committed(db)
        await enqueue_committed(db)
        await delete_committed_files(db)

    application.dependency_overrides[get_db] = _get_db
    application.dependency_overrides[get_redis] = lambda: redis
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


@pytest.fixture
async def make_client(app: FastAPI) -> AsyncIterator[Callable[[], AsyncClient]]:
    """Factory of independent clients (separate cookies) for multi-session scenarios."""
    clients: list[AsyncClient] = []

    def factory() -> AsyncClient:
        ac = AsyncClient(transport=ASGITransport(app=app), base_url="http://test")
        clients.append(ac)
        return ac

    yield factory
    for ac in clients:
        await ac.aclose()


@pytest.fixture(autouse=True)
def enqueued() -> Iterator[list[Job]]:
    """Background jobs of the test: recorded instead of going to ARQ."""
    jobs: list[Job] = []

    async def record(batch: Sequence[Job]) -> None:
        jobs.extend(batch)

    set_enqueuer(record)
    yield jobs
    set_enqueuer(None)


@pytest.fixture
def published() -> Iterator[list[DomainEvent]]:
    """Domain events handed to the publisher during the test."""
    events: list[DomainEvent] = []

    async def record(batch: Sequence[DomainEvent]) -> None:
        events.extend(batch)

    set_publisher(record)
    yield events
    set_publisher(None)
