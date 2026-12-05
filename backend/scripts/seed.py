"""Demo data: a team with boards like in the mockup, plus a board with 500 cards for load tests.

    docker compose exec api python -m scripts.seed            # development stack
    python -m scripts.seed --no-load-test                     # without the 500-card board

Users are created by the auth service, everything else goes through the real API in-process,
so the data obeys the same rules as anything made in the app. The 500 cards of the load-test
board are inserted in bulk. Running it again does nothing once the demo users exist.
All demo accounts share the password from SEED_PASSWORD (default: taskwave-demo1).
"""

import argparse
import asyncio
import os
import sys
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.db import SessionLocal, engine
from app.core.security import create_access_token
from app.main import create_app
from app.models import Card
from app.services import auth as auth_service

PASSWORD = os.environ.get("SEED_PASSWORD", "taskwave-demo1")

PEOPLE = {
    "anna": ("anna@example.com", "Anna Petrova"),
    "boris": ("boris@example.com", "Boris Ivanov"),
    "vera": ("vera@example.com", "Vera Smirnova"),
    "max": ("max@example.com", "Max Orlov"),
}

# (list, title, labels, assignees, priority, due in days, checklist, comments, description)
DEV_CARDS: list[tuple[Any, ...]] = [
    ("Backlog", "Dark theme for e-mails", ["UI"], [], "low", None, [], [], ""),
    ("Backlog", "Export a board to CSV", ["Feature"], [], None, None, [], [], ""),
    (
        "To do",
        "Card search by description",
        ["Feature", "Backend"],
        ["boris"],
        "medium",
        5,
        ["Trigram index", "Snippet with the match", "Filter by board"],
        [("anna", "Let's keep it under 300 ms on the demo data.")],
        "Search should find a card by any word of its title or description.",
    ),
    (
        "To do",
        "Keyboard shortcuts",
        ["Frontend"],
        ["vera"],
        "low",
        9,
        [],
        [],
        "`/` focuses the search, `n` adds a card, `?` lists the shortcuts.",
    ),
    (
        "In progress",
        "Drag and drop between lists",
        ["Frontend", "UI"],
        ["vera", "anna"],
        "high",
        2,
        ["Mouse", "Touch with a long press", "Keyboard"],
        [
            ("vera", "Touch works, keyboard is next."),
            ("anna", "Great! Remember the screen reader announcements."),
        ],
        "## Scope\n- Cards inside a list and between lists\n- Lists themselves\n",
    ),
    (
        "In progress",
        "Realtime presence",
        ["Backend"],
        ["boris"],
        "medium",
        3,
        ["Redis hash per board", "TTL for crashed instances"],
        [],
        "",
    ),
    (
        "Review",
        "Login form validation",
        ["Bug", "Frontend"],
        ["vera"],
        "critical",
        -1,
        ["Inline errors", "Password rules"],
        [("boris", "Found an edge case with spaces in the email, see the PR.")],
        "The error for a taken email should appear next to the field.",
    ),
    (
        "Done",
        "Project setup",
        ["Backend", "Frontend"],
        ["anna"],
        None,
        None,
        ["Docker compose", "CI", "Linters"],
        [],
        "",
    ),
    ("Done", "Database schema", ["Backend"], ["boris"], None, None, [], [], ""),
]

MARKETING_CARDS: list[tuple[Any, ...]] = [
    ("Ideas", "Landing page copy", ["Feature"], ["anna"], "medium", 7, [], [], ""),
    ("Ideas", "Product Hunt launch", [], [], None, None, [], [], ""),
    (
        "This week",
        "Screenshots for the store",
        ["UI"],
        ["vera"],
        "high",
        1,
        ["Light", "Dark"],
        [],
        "",
    ),
    ("Published", "Blog post: why kanban", [], ["anna"], None, None, [], [], ""),
]


class Seeder:
    def __init__(self, client: httpx.AsyncClient, tokens: dict[str, str], ids: dict[str, str]):
        self.client = client
        self.tokens = tokens
        self.ids = ids

    async def call(self, who: str, method: str, url: str, **kwargs: Any) -> Any:
        response = await self.client.request(
            method,
            f"/api/v1{url}",
            headers={"Authorization": f"Bearer {self.tokens[who]}"},
            **kwargs,
        )
        if response.status_code >= 400:
            raise RuntimeError(f"{method} {url}: {response.status_code} {response.text}")
        return response.json() if response.content else None

    async def board(
        self,
        workspace_id: str,
        title: str,
        background: str,
        lists: list[str],
        cards: list[tuple[Any, ...]],
    ) -> str:
        board = await self.call(
            "anna",
            "POST",
            f"/workspaces/{workspace_id}/boards",
            json={"title": title, "background": background},
        )
        list_ids = {}
        for name in lists:
            created = await self.call(
                "anna", "POST", f"/boards/{board['id']}/lists", json={"title": name}
            )
            list_ids[name] = created["id"]
        labels = {
            label["name"]: label["id"]
            for label in await self.call("anna", "GET", f"/boards/{board['id']}/labels")
        }
        now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        for list_name, card_title, tags, people, priority, due, items, comments, text in cards:
            body: dict[str, Any] = {"title": card_title, "description": text}
            if priority:
                body["priority"] = priority
            if due is not None:
                body["due_date"] = (now + timedelta(days=due, hours=18 - now.hour)).isoformat()
            card = await self.call("anna", "POST", f"/lists/{list_ids[list_name]}/cards", json=body)
            for tag in tags:
                await self.call("anna", "PUT", f"/cards/{card['id']}/labels/{labels[tag]}")
            for person in people:
                await self.call("anna", "PUT", f"/cards/{card['id']}/members/{self.ids[person]}")
            if items:
                checklists = (
                    await self.call(
                        "anna",
                        "POST",
                        f"/cards/{card['id']}/checklists",
                        json={"title": "Checklist"},
                    )
                )["checklists"]
                checklist_id = checklists[-1]["id"]
                for index, item in enumerate(items):
                    result = await self.call(
                        "anna", "POST", f"/checklists/{checklist_id}/items", json={"text": item}
                    )
                    if list_name == "Done" or index == 0:
                        new_item = result["checklists"][-1]["items"][-1]
                        await self.call(
                            "anna",
                            "PATCH",
                            f"/checklist-items/{new_item['id']}",
                            json={"is_done": True},
                        )
            for author, comment in comments:
                await self.call(
                    author, "POST", f"/cards/{card['id']}/comments", json={"text": comment}
                )
        return str(board["id"])


async def load_test_board(seeder: Seeder, workspace_id: str) -> None:
    """Five lists of 100 cards; the cards are inserted in one go."""
    board = await seeder.call(
        "anna",
        "POST",
        f"/workspaces/{workspace_id}/boards",
        json={"title": "Load test (500 cards)", "background": "color:#334155"},
    )
    lists = []
    for name in ("Backlog", "To do", "In progress", "Review", "Done"):
        lists.append(
            await seeder.call("anna", "POST", f"/boards/{board['id']}/lists", json={"title": name})
        )
    async with SessionLocal() as db:
        number = 0
        for board_list in lists:
            for index in range(100):
                number += 1
                db.add(
                    Card(
                        board_id=uuid.UUID(board["id"]),
                        list_id=uuid.UUID(board_list["id"]),
                        title=f"Task #{number}: {board_list['title'].lower()} item {index + 1}",
                        description="Generated for load testing." if number % 3 == 0 else "",
                        position=1024.0 * (index + 1),
                        created_by=uuid.UUID(seeder.ids["anna"]),
                    )
                )
        await db.commit()


async def seed(load_test: bool) -> None:
    async with SessionLocal() as db:
        if await auth_service.get_user_by_email(db, PEOPLE["anna"][0]) is not None:
            print("Demo data is already there (anna@example.com exists); nothing to do.")
            return
        ids: dict[str, str] = {}
        tokens: dict[str, str] = {}
        for key, (email, name) in PEOPLE.items():
            user, _ = await auth_service.register(
                db, email=email, password=PASSWORD, name=name, remember_me=False, user_agent="seed"
            )
            ids[key] = str(user.id)
            tokens[key] = create_access_token(user.id)

    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://seed") as client:
        seeder = Seeder(client, tokens, ids)
        team = await seeder.call("anna", "POST", "/workspaces", json={"name": "Diploma Team"})
        for person, role in (("boris", "admin"), ("vera", "member"), ("max", "viewer")):
            await seeder.call(
                "anna",
                "POST",
                f"/workspaces/{team['id']}/members",
                json={"email": PEOPLE[person][0], "role": role},
            )
        main = await seeder.board(
            team["id"],
            "TaskWave development",
            "color:#2B4FD8",
            ["Backlog", "To do", "In progress", "Review", "Done"],
            DEV_CARDS,
        )
        await seeder.board(
            team["id"],
            "Marketing launch",
            "color:#1F8A5B",
            ["Ideas", "This week", "Published"],
            MARKETING_CARDS,
        )
        await seeder.call("anna", "PUT", f"/boards/{main}/favorite")
        personal = next(
            item for item in await seeder.call("anna", "GET", "/workspaces") if item["is_personal"]
        )
        await seeder.board(
            personal["id"],
            "Reading list",
            "color:#7C3AED",
            ["To read", "Reading", "Finished"],
            [
                (
                    "To read",
                    "Designing Data-Intensive Applications",
                    [],
                    [],
                    None,
                    None,
                    [],
                    [],
                    "",
                ),
                ("Reading", "Refactoring UI", [], [], None, None, [], [], ""),
            ],
        )
        if load_test:
            await load_test_board(seeder, team["id"])

    print("Demo data created. Sign in as one of:")
    for email, name in PEOPLE.values():
        print(f"  {email:<20} {name}")
    print("Password: the SEED_PASSWORD value (default documented in README)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--no-load-test", action="store_true", help="skip the 500-card board")
    parser.add_argument(
        "--allow-prod", action="store_true", help="seed even when APP_ENV=prod (demo servers)"
    )
    args = parser.parse_args()
    if get_settings().is_prod and not args.allow_prod:
        sys.exit("APP_ENV=prod: refusing to add demo users (pass --allow-prod for a demo server)")

    async def run() -> None:
        try:
            await seed(load_test=not args.no_load_test)
        finally:
            await engine.dispose()

    asyncio.run(run())


if __name__ == "__main__":
    main()
