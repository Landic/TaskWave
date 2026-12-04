"""Email messages. Built in the request (where the data is) and sent by the worker."""

from datetime import datetime
from html import escape
from typing import TypedDict

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.jobs import enqueue_after_commit

SEND_EMAIL = "send_email"


class EmailMessage(TypedDict):
    to: str
    subject: str
    text: str
    html: str


def invitation_email(
    *,
    to: str,
    inviter: str,
    workspace: str,
    role: str,
    token: str,
    expires_at: datetime,
) -> EmailMessage:
    link = f"{get_settings().frontend_url.rstrip('/')}/invite/{token}"
    expires = expires_at.strftime("%d %b %Y")
    text = (
        f'{inviter} invited you to the workspace "{workspace}" on TaskWave as {role}.\n\n'
        f"Accept the invitation: {link}\n\n"
        f"The link works until {expires}. If you did not expect this email, ignore it."
    )
    html = (
        '<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;color:#0f172a">'
        f"<p><strong>{escape(inviter)}</strong> invited you to the workspace "
        f"<strong>{escape(workspace)}</strong> on TaskWave as {escape(role)}.</p>"
        f'<p><a href="{escape(link)}" style="display:inline-block;padding:10px 16px;'
        'background:#2B4FCF;color:#ffffff;border-radius:8px;text-decoration:none">'
        "Accept the invitation</a></p>"
        f'<p style="color:#64748b;font-size:13px">The link works until {escape(expires)}. '
        "If you did not expect this email, ignore it.</p></body></html>"
    )
    return EmailMessage(
        to=to, subject=f"{inviter} invited you to {workspace} on TaskWave", text=text, html=html
    )


def send_after_commit(db: AsyncSession, message: EmailMessage) -> None:
    enqueue_after_commit(db, SEND_EMAIL, dict(message))
