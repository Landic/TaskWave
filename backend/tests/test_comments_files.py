"""Comments, mentions, attachments and avatars (T11)."""

import uuid
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.events import DomainEvent
from app.models import Attachment, Board, Card, Notification
from app.storage import LocalStorage, get_storage
from app.storage.uploads import safe_filename
from app.storage.urls import attachment_url, verify_attachment_signature
from tests.factories import Team, build_team, create_board, create_card, create_list

API = "/api/v1"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x01" * 64
PDF = b"%PDF-1.7\n" + b"x" * 100
EXE = b"MZ\x90\x00\x03" + b"\x00" * 100


@pytest.fixture
async def team(db: AsyncSession) -> Team:
    return await build_team(db)


@pytest.fixture
async def board(db: AsyncSession, team: Team) -> Board:
    return await create_board(db, team.workspace, team.users["owner"])


@pytest.fixture
async def card(db: AsyncSession, board: Board) -> Card:
    return await create_card(db, await create_list(db, board), "Login page")


def mention(name: str, user_id: object) -> str:
    return f"@[{name}](user:{user_id})"


def storage_path(key: str) -> Path:
    storage = get_storage()
    assert isinstance(storage, LocalStorage)
    return storage.path(key)


async def upload(
    client: AsyncClient,
    card: Card,
    headers: dict[str, str],
    name: str = "screen.png",
    content: bytes = PNG,
    content_type: str = "image/png",
) -> dict:
    response = await client.post(
        f"{API}/cards/{card.id}/attachments",
        files={"file": (name, content, content_type)},
        headers=headers,
    )
    return {"status": response.status_code, **response.json()}


async def tile(client: AsyncClient, board: Board, card: Card, headers: dict[str, str]) -> dict:
    body = (await client.get(f"{API}/boards/{board.id}", headers=headers)).json()
    return next(t for lst in body["lists"] for t in lst["cards"] if t["id"] == str(card.id))


# --- Comments ---------------------------------------------------------------------------------


async def test_comment_feed_counts_and_events(
    client: AsyncClient, team: Team, board: Board, card: Card, published: list[DomainEvent]
) -> None:
    headers = team.headers["member"]
    for text in ("First", "  Second  ", "Third"):
        response = await client.post(
            f"{API}/cards/{card.id}/comments", json={"text": text}, headers=headers
        )
        assert response.status_code == 201, response.text
    body = response.json()
    assert body["author"]["name"] == "Member"
    assert body["edited_at"] is None

    first = (await client.get(f"{API}/cards/{card.id}/comments?limit=2", headers=headers)).json()
    assert [c["text"] for c in first["items"]] == ["Third", "Second"]
    rest = await client.get(
        f"{API}/cards/{card.id}/comments?limit=2&cursor={first['next_cursor']}", headers=headers
    )
    assert [c["text"] for c in rest.json()["items"]] == ["First"]
    assert rest.json()["next_cursor"] is None

    assert (await tile(client, board, card, headers))["comments_count"] == 3
    full = (await client.get(f"{API}/cards/{card.id}", headers=headers)).json()
    assert full["comments_count"] == 3
    assert [e.type for e in published][-2:] == ["comment.created", "card.updated"]
    assert published[-1].data["card"]["comments_count"] == 3

    history = (await client.get(f"{API}/cards/{card.id}/activity", headers=headers)).json()
    assert history["items"][0]["action"] == "comment.added"
    assert history["items"][0]["payload"]["excerpt"] == "Third"


async def test_comment_validation_and_permissions(
    client: AsyncClient, db: AsyncSession, team: Team, card: Card
) -> None:
    url = f"{API}/cards/{card.id}/comments"
    assert (
        await client.post(url, json={"text": "  "}, headers=team.headers["member"])
    ).status_code == 422
    too_long = await client.post(url, json={"text": "x" * 5001}, headers=team.headers["member"])
    assert too_long.status_code == 422
    assert (
        await client.post(url, json={"text": "hi"}, headers=team.headers["viewer"])
    ).status_code == 403
    assert (await client.get(url, headers=team.headers["viewer"])).status_code == 200
    assert (await client.get(url, headers=team.headers["outsider"])).status_code == 404
    assert (await client.get(url)).status_code == 404


async def test_public_board_comments_are_readable_anonymously(
    client: AsyncClient, db: AsyncSession, team: Team
) -> None:
    public = await create_board(db, team.workspace, is_public=True)
    card = await create_card(db, await create_list(db, public))
    await client.post(
        f"{API}/cards/{card.id}/comments", json={"text": "Hello"}, headers=team.headers["member"]
    )
    response = await client.get(f"{API}/cards/{card.id}/comments")
    assert response.status_code == 200
    assert [c["text"] for c in response.json()["items"]] == ["Hello"]
    # Seeing the board is not enough to comment
    denied = await client.post(
        f"{API}/cards/{card.id}/comments", json={"text": "x"}, headers=team.headers["outsider"]
    )
    assert denied.status_code == 403


async def test_mentions_notify_only_board_members(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, card: Card
) -> None:
    board.is_public = True
    await db.flush()
    text = (
        f"Please check, {mention('Admin', team.id('admin'))} and "
        f"{mention('Outsider', team.id('outsider'))} {mention('Ghost', uuid.uuid4())} "
        f"{mention('Me', team.id('member'))} {mention('Admin', team.id('admin'))}"
    )
    response = await client.post(
        f"{API}/cards/{card.id}/comments", json={"text": text}, headers=team.headers["member"]
    )
    assert response.status_code == 201
    assert response.json()["text"] == text

    notes = list(await db.scalars(select(Notification)))
    # The outsider only sees the public board: no notification; nor for the author or a stranger
    assert [(n.user_id, n.type) for n in notes] == [(team.users["admin"].id, "comment.mentioned")]
    assert notes[0].payload["excerpt"].startswith("Please check, @Admin and @Outsider")
    assert notes[0].payload["card_title"] == "Login page"
    assert notes[0].payload["comment_id"] == response.json()["id"]


async def test_editing_notifies_only_new_mentions(
    client: AsyncClient, db: AsyncSession, team: Team, card: Card
) -> None:
    headers = team.headers["member"]
    created = await client.post(
        f"{API}/cards/{card.id}/comments",
        json={"text": f"Hi {mention('Admin', team.id('admin'))}"},
        headers=headers,
    )
    comment_id = created.json()["id"]
    edited = await client.patch(
        f"{API}/comments/{comment_id}",
        json={"text": f"Hi {mention('Admin', team.id('admin'))} {mention('V', team.id('viewer'))}"},
        headers=headers,
    )
    assert edited.status_code == 200
    assert edited.json()["edited_at"] is not None
    notes = list(await db.scalars(select(Notification).order_by(Notification.created_at)))
    assert [n.user_id for n in notes] == [team.users["admin"].id, team.users["viewer"].id]

    unchanged = await client.patch(
        f"{API}/comments/{comment_id}", json={"text": edited.json()["text"]}, headers=headers
    )
    assert unchanged.json()["edited_at"] == edited.json()["edited_at"]


async def test_only_author_edits_and_moderators_delete(
    client: AsyncClient, team: Team, board: Board, card: Card
) -> None:
    created = await client.post(
        f"{API}/cards/{card.id}/comments", json={"text": "Mine"}, headers=team.headers["member"]
    )
    url = f"{API}/comments/{created.json()['id']}"
    for name in ("admin", "owner"):
        denied = await client.patch(url, json={"text": "Theirs"}, headers=team.headers[name])
        assert denied.status_code == 403
        assert denied.json()["error"]["code"] == "not_comment_author"

    other = await client.post(
        f"{API}/cards/{card.id}/comments", json={"text": "Admin's"}, headers=team.headers["admin"]
    )
    other_url = f"{API}/comments/{other.json()['id']}"
    assert (await client.delete(other_url, headers=team.headers["member"])).status_code == 403
    assert (await client.delete(other_url, headers=team.headers["viewer"])).status_code == 403
    assert (await client.delete(other_url, headers=team.headers["outsider"])).status_code == 404

    # Moderation: an admin deletes a member's comment; the author deletes their own
    assert (await client.delete(url, headers=team.headers["admin"])).status_code == 204
    assert (await client.delete(other_url, headers=team.headers["admin"])).status_code == 204
    assert (await tile(client, board, card, team.headers["member"]))["comments_count"] == 0
    assert (
        await client.patch(url, json={"text": "x"}, headers=team.headers["member"])
    ).status_code == 404


# --- Attachments ------------------------------------------------------------------------------


async def test_upload_list_and_download(
    client: AsyncClient,
    db: AsyncSession,
    team: Team,
    board: Board,
    card: Card,
    published: list[DomainEvent],
) -> None:
    headers = team.headers["member"]
    image = await upload(client, card, headers)
    assert image["status"] == 201, image
    assert (image["filename"], image["size"], image["content_type"]) == (
        "screen.png",
        len(PNG),
        "image/png",
    )
    assert image["is_image"] is True
    assert image["uploaded_by"]["name"] == "Member"
    doc = await upload(client, card, headers, "Отчёт (final).pdf", PDF, "application/pdf")
    assert doc["status"] == 201
    assert doc["is_image"] is False

    listed = (await client.get(f"{API}/cards/{card.id}/attachments", headers=headers)).json()
    assert [a["filename"] for a in listed] == ["Отчёт (final).pdf", "screen.png"]
    full = (await client.get(f"{API}/cards/{card.id}", headers=headers)).json()
    assert [a["id"] for a in full["attachments"]] == [doc["id"], image["id"]]
    assert (await tile(client, board, card, headers))["attachments_count"] == 2
    assert [e.type for e in published][:2] == ["attachment.created", "card.updated"]

    # The signed link works without signing in
    response = await client.get(image["url"])
    assert response.status_code == 200
    assert response.content == PNG
    assert response.headers["content-type"] == "image/png"
    assert response.headers["content-disposition"].startswith("inline;")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in response.headers["content-security-policy"]

    pdf = await client.get(doc["url"])
    assert pdf.content == PDF
    disposition = pdf.headers["content-disposition"]
    assert disposition.startswith("attachment;")
    assert "filename*=UTF-8''%D0%9E%D1%82%D1%87%D1%91%D1%82%20%28final%29.pdf" in disposition

    history = (await client.get(f"{API}/cards/{card.id}/activity", headers=headers)).json()
    assert history["items"][0]["action"] == "attachment.added"


async def test_download_without_a_valid_link_needs_access(
    client: AsyncClient, team: Team, card: Card
) -> None:
    item = await upload(client, card, team.headers["member"])
    plain = f"{API}/attachments/{item['id']}/download"
    assert (await client.get(plain)).status_code == 404
    assert (await client.get(plain, headers=team.headers["outsider"])).status_code == 404
    assert (await client.get(plain, headers=team.headers["viewer"])).status_code == 200

    query = parse_qs(urlparse(item["url"]).query)
    expires = int(query["expires"][0])
    tampered = f"{plain}?expires={expires + 86400}&sig={query['sig'][0]}"
    assert (await client.get(tampered)).status_code == 404
    other_id = f"{API}/attachments/{uuid.uuid4()}/download?expires={expires}&sig={query['sig'][0]}"
    assert (await client.get(other_id)).status_code == 404


def test_signed_links_expire() -> None:
    attachment_id = uuid.uuid4()
    url = attachment_url(attachment_id, now=1_000_000)
    query = parse_qs(urlparse(url).query)
    expires, sig = int(query["expires"][0]), query["sig"][0]
    assert verify_attachment_signature(attachment_id, expires, sig, now=1_000_000)
    assert verify_attachment_signature(attachment_id, expires, sig, now=expires - 1)
    assert not verify_attachment_signature(attachment_id, expires, sig, now=expires)
    assert not verify_attachment_signature(uuid.uuid4(), expires, sig, now=1_000_000)
    # Stable within a day, so browsers can cache images
    assert attachment_url(attachment_id, now=1_000_000) == attachment_url(
        attachment_id, now=1_000_100
    )


async def test_size_limit_is_exact(
    client: AsyncClient, db: AsyncSession, team: Team, card: Card
) -> None:
    headers = team.headers["member"]
    limit = get_settings().max_attachment_bytes
    too_big = await upload(client, card, headers, "big.pdf", PDF + b"x" * (limit + 1 - len(PDF)))
    assert too_big["status"] == 413
    assert too_big["error"]["code"] == "file_too_large"
    assert too_big["error"]["details"] == {"max_bytes": limit}
    exact = await upload(client, card, headers, "exact.pdf", PDF + b"x" * (limit - len(PDF)))
    assert exact["status"] == 201
    assert exact["size"] == limit
    keys = list(await db.scalars(select(Attachment.file_path)))
    assert len(keys) == 1
    # Nothing of the rejected upload stays in storage
    assert {p.name for p in storage_path(keys[0]).parent.iterdir()} == {Path(keys[0]).name}


async def test_oversized_body_is_rejected_while_streaming(
    client: AsyncClient, team: Team, card: Card
) -> None:
    limit = get_settings().max_attachment_bytes
    response = await client.post(
        f"{API}/cards/{card.id}/attachments",
        files={"file": ("huge.pdf", PDF + b"x" * (limit + 200_000), "application/pdf")},
        headers=team.headers["member"],
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "file_too_large"


@pytest.mark.parametrize(
    ("name", "content", "code"),
    [
        ("virus.png", EXE, "file_type_mismatch"),
        ("virus.exe", EXE, "unsupported_file_type"),
        ("logo.svg", b"<svg onload=alert(1)>", "unsupported_file_type"),
        ("page.html", b"<script>", "unsupported_file_type"),
        ("noextension", b"hello", "unsupported_file_type"),
        ("notes.txt", b"text\x00with nul", "file_type_mismatch"),
        ("photo.jpg", PNG, "file_type_mismatch"),
    ],
)
async def test_rejected_types(
    client: AsyncClient,
    db: AsyncSession,
    team: Team,
    card: Card,
    name: str,
    content: bytes,
    code: str,
) -> None:
    result = await upload(client, card, team.headers["member"], name, content, "image/png")
    assert result["status"] == 415
    assert result["error"]["code"] == code
    assert list(await db.scalars(select(Attachment))) == []


async def test_accepted_types(client: AsyncClient, team: Team, card: Card) -> None:
    headers = team.headers["member"]
    cases = {
        "notes.md": ("# Привет\n".encode(), "text/markdown; charset=utf-8"),
        "spec.docx": (b"PK\x03\x04" + b"\x00" * 30, None),
        "photo.JPEG": (b"\xff\xd8\xff\xe0" + b"\x00" * 30, "image/jpeg"),
        "anim.webp": (b"RIFF\x00\x00\x00\x00WEBPVP8 ", "image/webp"),
    }
    for name, (content, expected) in cases.items():
        result = await upload(client, card, headers, name, content, "application/octet-stream")
        assert result["status"] == 201, (name, result)
        if expected:
            assert result["content_type"] == expected


async def test_empty_file_is_rejected(client: AsyncClient, team: Team, card: Card) -> None:
    result = await upload(client, card, team.headers["member"], "empty.txt", b"")
    assert result["status"] == 400
    assert result["error"]["code"] == "empty_file"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("../../etc/passwd.txt", "passwd.txt"),
        ("..\\..\\windows\\win.ini.txt", "win.ini.txt"),
        ("/abs/path/report.pdf", "report.pdf"),
        ("a\x00b<c>:d|e?.txt", "a_b_c__d_e_.txt"),
        ("..", "file"),
        ("", "file"),
        (None, "file"),
        ("  .hidden.txt  ", "hidden.txt"),
        ("x" * 300 + ".pdf", "x" * 251 + ".pdf"),
    ],
)
def test_safe_filename(raw: str | None, expected: str) -> None:
    assert safe_filename(raw) == expected


async def test_path_traversal_in_name_stays_inside_storage(
    client: AsyncClient, db: AsyncSession, team: Team, card: Card
) -> None:
    result = await upload(
        client, card, team.headers["member"], "../../../../tmp/evil.txt", b"hello", "text/plain"
    )
    assert result["status"] == 201
    assert result["filename"] == "evil.txt"
    key = await db.scalar(select(Attachment.file_path))
    assert key is not None
    assert key.startswith(f"attachments/{card.id.hex}/")
    assert "evil" not in key
    storage = get_storage()
    assert isinstance(storage, LocalStorage)
    assert storage_path(key).is_relative_to(storage.root)
    assert storage_path(key).read_bytes() == b"hello"
    with pytest.raises(ValueError, match="Invalid storage key"):
        storage_path("attachments/../../etc/passwd")


async def test_attachment_permissions_and_deletion(
    client: AsyncClient,
    db: AsyncSession,
    team: Team,
    board: Board,
    card: Card,
    published: list[DomainEvent],
) -> None:
    assert (await upload(client, card, team.headers["viewer"]))["status"] == 403
    assert (await upload(client, card, team.headers["outsider"]))["status"] == 404
    mine = await upload(client, card, team.headers["member"])
    theirs = await upload(client, card, team.headers["admin"])
    keys = {row.id: row.file_path for row in await db.scalars(select(Attachment))}

    denied = await client.delete(
        f"{API}/attachments/{theirs['id']}", headers=team.headers["member"]
    )
    assert denied.status_code == 403
    assert (
        await client.delete(f"{API}/attachments/{mine['id']}", headers=team.headers["viewer"])
    ).status_code == 403

    assert (
        await client.delete(f"{API}/attachments/{mine['id']}", headers=team.headers["member"])
    ).status_code == 204
    assert (
        await client.delete(f"{API}/attachments/{theirs['id']}", headers=team.headers["owner"])
    ).status_code == 204
    # Files are removed once the deletion is committed
    for key in keys.values():
        assert not storage_path(key).exists()
    assert (await tile(client, board, card, team.headers["member"]))["attachments_count"] == 0
    assert "attachment.deleted" in [e.type for e in published]
    gone = await client.get(mine["url"])
    assert gone.status_code == 404


async def test_attachment_limit_per_card(
    client: AsyncClient, db: AsyncSession, team: Team, card: Card
) -> None:
    db.add_all(
        Attachment(
            card_id=card.id,
            filename=f"f{i}.txt",
            file_path=f"attachments/{card.id.hex}/{uuid.uuid4().hex}",
            size=1,
            content_type="text/plain",
        )
        for i in range(get_settings().max_attachments_per_card)
    )
    await db.flush()
    result = await upload(client, card, team.headers["member"])
    assert result["status"] == 409
    assert result["error"]["code"] == "too_many_attachments"


async def test_image_cover(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, card: Card
) -> None:
    headers = team.headers["member"]
    image = await upload(client, card, headers)
    doc = await upload(client, card, headers, "spec.pdf", PDF)
    url = f"{API}/cards/{card.id}"

    colored = await client.patch(url, json={"cover_color": "#2B4FCF"}, headers=headers)
    assert colored.json()["cover_color"] == "#2B4FCF"
    covered = await client.patch(url, json={"cover_attachment_id": image["id"]}, headers=headers)
    assert covered.status_code == 200, covered.text
    body = covered.json()
    assert body["cover_attachment_id"] == image["id"]
    assert body["cover_color"] is None
    assert body["cover_url"] == image["url"]
    assert (await tile(client, board, card, headers))["cover_url"] == image["url"]

    not_image = await client.patch(url, json={"cover_attachment_id": doc["id"]}, headers=headers)
    assert not_image.json()["error"]["code"] == "cover_not_image"
    other_card = await create_card(db, await create_list(db, board, "Other"))
    foreign = await upload(client, other_card, headers)
    refused = await client.patch(url, json={"cover_attachment_id": foreign["id"]}, headers=headers)
    assert refused.status_code == 404
    both = await client.patch(
        url, json={"cover_attachment_id": image["id"], "cover_color": "#000000"}, headers=headers
    )
    assert both.json()["error"]["code"] == "cover_conflict"

    # Deleting the cover image removes the cover
    await client.delete(f"{API}/attachments/{image['id']}", headers=headers)
    after = (await client.get(url, headers=headers)).json()
    assert after["cover_attachment_id"] is None
    assert after["cover_url"] is None

    image2 = await upload(client, card, headers)
    await client.patch(url, json={"cover_attachment_id": image2["id"]}, headers=headers)
    recolored = await client.patch(url, json={"cover_color": "#FF0000"}, headers=headers)
    assert recolored.json()["cover_attachment_id"] is None
    cleared = await client.patch(url, json={"cover_color": None}, headers=headers)
    assert cleared.json()["cover_color"] is None


@pytest.mark.parametrize("target", ["card", "list", "board"])
async def test_deleting_containers_removes_files(
    client: AsyncClient, db: AsyncSession, team: Team, board: Board, card: Card, target: str
) -> None:
    headers = team.headers["owner"]
    await upload(client, card, headers)
    key = await db.scalar(select(Attachment.file_path))
    assert key is not None
    assert storage_path(key).exists()
    url = {
        "card": f"{API}/cards/{card.id}",
        "list": f"{API}/lists/{card.list_id}",
        "board": f"{API}/boards/{board.id}",
    }[target]
    response = await client.delete(url, headers=headers)
    assert response.status_code == 204, response.text
    assert not storage_path(key).exists()


# --- Avatar -----------------------------------------------------------------------------------


async def test_avatar_upload_replace_and_remove(client: AsyncClient, team: Team) -> None:
    headers = team.headers["member"]
    first = await client.post(
        f"{API}/users/me/avatar", files={"file": ("me.png", PNG, "image/png")}, headers=headers
    )
    assert first.status_code == 200, first.text
    url = first.json()["avatar_url"]
    assert url.startswith(f"/api/v1/avatars/{team.users['member'].id.hex}/")
    assert url.endswith(".png")

    served = await client.get(url)
    assert served.status_code == 200
    assert served.content == PNG
    assert served.headers["content-type"] == "image/png"
    assert "immutable" in served.headers["cache-control"]

    second = await client.post(
        f"{API}/users/me/avatar",
        files={"file": ("me.jpg", b"\xff\xd8\xff\xe0" + b"\x00" * 20, "image/jpeg")},
        headers=headers,
    )
    new_url = second.json()["avatar_url"]
    assert new_url != url
    assert (await client.get(url)).status_code == 404
    me = (await client.get(f"{API}/users/me", headers=headers)).json()
    assert me["avatar_url"] == new_url

    removed = await client.delete(f"{API}/users/me/avatar", headers=headers)
    assert removed.json()["avatar_url"] is None
    assert (await client.get(new_url)).status_code == 404


async def test_avatar_validation(client: AsyncClient, team: Team) -> None:
    headers = team.headers["member"]
    limit = get_settings().max_avatar_bytes
    big = await client.post(
        f"{API}/users/me/avatar",
        files={"file": ("me.png", PNG + b"\x00" * (limit + 1 - len(PNG)), "image/png")},
        headers=headers,
    )
    assert big.status_code == 413
    pdf = await client.post(
        f"{API}/users/me/avatar", files={"file": ("me.pdf", PDF, "image/png")}, headers=headers
    )
    assert pdf.status_code == 415
    fake = await client.post(
        f"{API}/users/me/avatar", files={"file": ("me.png", EXE, "image/png")}, headers=headers
    )
    assert fake.status_code == 415
    assert (
        await client.post(f"{API}/users/me/avatar", files={"file": ("me.png", PNG)})
    ).status_code == 401


@pytest.mark.parametrize("filename", ["..%2F..%2Fetc%2Fpasswd", "x.png", "a" * 32 + ".svg"])
async def test_avatar_names_are_checked(client: AsyncClient, filename: str) -> None:
    response = await client.get(f"{API}/avatars/{uuid.uuid4().hex}/{filename}")
    assert response.status_code == 404


# --- Upload guard -----------------------------------------------------------------------------


async def _run_guard(chunks: list[bytes], *, content_length: int | None = None) -> list[dict]:
    from starlette.types import Message

    from app.core.upload_limit import UploadLimitMiddleware

    async def app(scope: dict, receive: object, send: object) -> None:
        # Reads the body like a parser and fails if the client "disconnects"
        status = 201
        while True:
            message = await receive()  # type: ignore[operator]
            if message["type"] == "http.disconnect":
                status = 400
                break
            if not message.get("more_body"):
                break
        await send({"type": "http.response.start", "status": status, "headers": []})  # type: ignore[operator]
        await send({"type": "http.response.body", "body": b"app"})  # type: ignore[operator]

    guard = UploadLimitMiddleware(app, limits=[(r"/upload", lambda: 100)])
    incoming = [
        {"type": "http.request", "body": chunk, "more_body": i < len(chunks) - 1}
        for i, chunk in enumerate(chunks)
    ]
    sent: list[dict] = []

    async def receive() -> Message:
        return incoming.pop(0)

    async def send(message: Message) -> None:
        sent.append(message)

    headers = [] if content_length is None else [(b"content-length", str(content_length).encode())]
    scope = {"type": "http", "method": "POST", "path": "/upload", "headers": headers}
    await guard(scope, receive, send)
    return sent


async def test_guard_stops_a_chunked_body_over_the_limit() -> None:
    from app.core.upload_limit import FRAMING_ALLOWANCE

    sent = await _run_guard([b"x" * 1024] * ((100 + FRAMING_ALLOWANCE) // 1024 + 2))
    assert sent[0]["status"] == 413
    assert b"file_too_large" in sent[1]["body"]
    assert len(sent) == 2


async def test_guard_passes_small_bodies_and_other_paths() -> None:
    sent = await _run_guard([b"a" * 50, b"b" * 50])
    assert sent[0]["status"] == 201
    assert sent[1]["body"] == b"app"
