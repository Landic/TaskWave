"""API response times on seeded data (docs/PERFORMANCE.md).

    python -m scripts.measure_api https://localhost --insecure     # through nginx, self-signed
    python -m scripts.measure_api http://localhost:8010             # the dev API directly

Signs in as the demo user (scripts/seed.py), then sends every request REQUESTS times with
CONCURRENCY at once and prints p50 / p95 / max per endpoint. Changes go to the load-test board.
"""

import argparse
import asyncio
import os
import statistics
import time
from collections.abc import Awaitable, Callable

import httpx

PASSWORD = os.environ.get("SEED_PASSWORD", "taskwave-demo1")


def percentile(values: list[float], share: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, round(share * (len(ordered) - 1)))]


async def measure(
    name: str, request: Callable[[], Awaitable[httpx.Response]], count: int, concurrency: int
) -> tuple[str, list[float]]:
    times: list[float] = []
    gate = asyncio.Semaphore(concurrency)

    async def one() -> None:
        async with gate:
            started = time.perf_counter()
            response = await request()
            times.append((time.perf_counter() - started) * 1000)
            if response.status_code >= 400:
                raise RuntimeError(f"{name}: {response.status_code} {response.text[:200]}")

    await asyncio.gather(*(one() for _ in range(count)))
    return name, times


async def run(base: str, verify: bool, count: int, concurrency: int) -> None:
    async with httpx.AsyncClient(base_url=f"{base}/api/v1", verify=verify, timeout=30) as client:
        login = await client.post(
            "/auth/login", json={"email": "anna@example.com", "password": PASSWORD}
        )
        login.raise_for_status()
        client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"

        workspaces = (await client.get("/workspaces")).json()
        team = next(item for item in workspaces if item["name"] == "Diploma Team")
        boards = {
            b["title"]: b for b in (await client.get(f"/workspaces/{team['id']}/boards")).json()
        }
        main = boards["TaskWave development"]["id"]
        big = boards["Load test (500 cards)"]["id"]
        big_board = (await client.get(f"/boards/{big}")).json()
        lists = big_board["lists"]
        a_card = lists[0]["cards"][0]["id"]
        target_list = lists[1]["id"]

        async def create() -> httpx.Response:
            return await client.post(f"/lists/{lists[0]['id']}/cards", json={"title": "Measured"})

        async def move() -> httpx.Response:
            return await client.post(f"/cards/{a_card}/move", json={"list_id": target_list})

        cases: list[tuple[str, Callable[[], Awaitable[httpx.Response]]]] = [
            ("GET /workspaces", lambda: client.get("/workspaces")),
            ("GET /workspaces/{id}/boards", lambda: client.get(f"/workspaces/{team['id']}/boards")),
            ("GET /boards/{id} (9 cards)", lambda: client.get(f"/boards/{main}")),
            ("GET /boards/{id} (500 cards)", lambda: client.get(f"/boards/{big}")),
            ("GET /cards/{id}", lambda: client.get(f"/cards/{a_card}")),
            (
                "PATCH /cards/{id}",
                lambda: client.patch(f"/cards/{a_card}", json={"priority": "high"}),
            ),
            ("POST /lists/{id}/cards", create),
            ("POST /cards/{id}/move", move),
            ("GET /search?q=task", lambda: client.get("/search", params={"q": "task"})),
            ("GET /notifications", lambda: client.get("/notifications")),
        ]
        results: list[tuple[str, list[float]]] = []
        all_times: list[float] = []
        for name, request in cases:
            await request()  # warm-up
            result = await measure(name, request, count, concurrency)
            results.append(result)
            all_times += result[1]

    print(f"{count} requests per endpoint, {concurrency} at once, against {base}\n")
    print(f"{'endpoint':<32}{'p50 ms':>8}{'p95 ms':>8}{'max ms':>8}")
    for name, times in results:
        print(
            f"{name:<32}{statistics.median(times):>8.0f}"
            f"{percentile(times, 0.95):>8.0f}{max(times):>8.0f}"
        )
    overall = f"{statistics.median(all_times):>8.0f}{percentile(all_times, 0.95):>8.0f}"
    print(f"{'all requests':<32}{overall}")
    print(f"share under 300 ms: {sum(t < 300 for t in all_times) / len(all_times):.1%}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("base", help="site address, e.g. https://localhost")
    parser.add_argument("--insecure", action="store_true", help="accept a self-signed certificate")
    parser.add_argument("--requests", type=int, default=100)
    parser.add_argument("--concurrency", type=int, default=10)
    args = parser.parse_args()
    asyncio.run(run(args.base.rstrip("/"), not args.insecure, args.requests, args.concurrency))


if __name__ == "__main__":
    main()
