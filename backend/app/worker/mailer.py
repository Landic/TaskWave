"""SMTP delivery (aiosmtplib): Mailpit in development, a real server in production."""

from email.message import EmailMessage as MimeMessage

import aiosmtplib

from app.core.config import get_settings
from app.services.emails import EmailMessage


def to_mime(message: EmailMessage) -> MimeMessage:
    mime = MimeMessage()
    mime["From"] = get_settings().smtp_from
    mime["To"] = message["to"]
    mime["Subject"] = message["subject"]
    mime.set_content(message["text"])
    mime.add_alternative(message["html"], subtype="html")
    return mime


async def deliver(message: EmailMessage) -> None:
    settings = get_settings()
    await aiosmtplib.send(
        to_mime(message),
        hostname=settings.smtp_host,
        port=settings.smtp_port,
        username=settings.smtp_username,
        password=settings.smtp_password,
        start_tls=settings.smtp_starttls,
        timeout=settings.smtp_timeout_seconds,
    )
