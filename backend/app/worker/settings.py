"""ARQ worker: emails and the due-date reminder cron (every 15 minutes)."""

import logging
from datetime import UTC, datetime
from typing import Any, ClassVar

from aiosmtplib import SMTPException
from arq import Retry, cron
from arq.connections import RedisSettings
from arq.cron import CronJob
from arq.typing import WorkerCoroutine
from arq.worker import Function, func

from app.core.config import get_settings
from app.core.db import SessionLocal, engine
from app.core.events import publish_committed, set_publisher
from app.core.logging import setup_logging
from app.core.redis import close_redis, get_redis
from app.realtime.broker import RedisPublisher
from app.services import reminders
from app.services.emails import SEND_EMAIL, EmailMessage
from app.worker.mailer import deliver

logger = logging.getLogger(__name__)

EMAIL_TRIES = 5


async def send_email(ctx: dict[str, Any], message: EmailMessage) -> None:
    try:
        await deliver(message)
    except (SMTPException, OSError) as error:
        tries: int = ctx.get("job_try", 1)
        if tries >= EMAIL_TRIES:
            raise
        logger.warning("Email to %s failed (%s), retry %d", message["to"], error, tries)
        raise Retry(defer=30 * tries) from error
    logger.info("Email sent: %s", message["subject"])


async def due_reminders(ctx: dict[str, Any]) -> int:
    async with SessionLocal() as db:
        count = await reminders.send_due_reminders(db, datetime.now(UTC))
        # Notifications reach open /ws/me sockets
        await publish_committed(db)
    if count:
        logger.info("Due reminders for %d cards", count)
    return count


async def startup(ctx: dict[str, Any]) -> None:
    settings = get_settings()
    setup_logging(settings.log_level, json_format=settings.is_prod)
    # arq has its own handler: its records would print twice through the root logger
    logging.getLogger("arq").propagate = False
    set_publisher(RedisPublisher(get_redis))


async def shutdown(ctx: dict[str, Any]) -> None:
    set_publisher(None)
    await close_redis()
    await engine.dispose()


class WorkerSettings:
    functions: ClassVar[list[Function | WorkerCoroutine]] = [
        func(send_email, name=SEND_EMAIL, max_tries=EMAIL_TRIES)
    ]
    cron_jobs: ClassVar[list[CronJob]] = [
        cron(due_reminders, minute={0, 15, 30, 45}, run_at_startup=True, unique=True)
    ]
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    on_startup = startup
    on_shutdown = shutdown
    max_jobs = 10
