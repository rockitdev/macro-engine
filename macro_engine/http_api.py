"""Local JSON API for the macro tracker.

Stdlib only. Defaults to 127.0.0.1. During development the Vite app in
``web/`` proxies ``/api`` here. When ``web/dist`` exists, this process also
serves the built app.

    python -m macro_engine.http_api
"""

from __future__ import annotations

import argparse
import hmac
import json
import os
import re
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import activity, barcode as _barcode_mod, coach, db, fit_meal as _fit_meal_mod, health_import, importer, kitchen, resolve, store, tracker
from . import meal_planner
from .fit_meal import set_meals_per_day as _set_meals_per_day, get_meals_per_day as _get_meals_per_day

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_STATIC = ROOT / "web" / "dist"
MAX_BODY = 1_000_000

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json",
    ".map": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".webmanifest": "application/manifest+json",
}


_food_detail = kitchen.food_detail


def _recipe_fields(body: dict) -> dict:
    """The ingredient/shape fields shared by creating and updating a recipe."""
    out = {}
    for key in ("items", "log_ids"):
        if body.get(key) is not None:
            if not isinstance(body[key], list):
                raise ValueError(f"{key} must be a list")
            out[key] = body[key]
    return out


def _day(con, date: str | None) -> dict:
    summary = tracker.remaining(con, date)
    entries = tracker.day_log(con, summary["date"])
    for entry in entries:
        entry["estimated"] = bool(entry["estimated"])
    return {"entries": entries, **summary,
            "complete": tracker.is_day_complete(con, summary["date"])}


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        self.status = status
        self.message = message
        super().__init__(message)


def _query_date(qs: dict) -> str | None:
    raw = (qs.get("date") or [None])[0]
    if raw is None or raw == "":
        return None
    return tracker._valid_date(raw)


def _query_limit(qs: dict) -> int:
    raw = (qs.get("limit") or [None])[0]
    if raw is None:
        return 8
    try:
        limit = int(raw)
    except (TypeError, ValueError):
        raise ValueError("limit must be an integer")
    if not 1 <= limit <= 25:
        raise ValueError("limit must be between 1 and 25")
    return limit


def _as_int(value, field: str) -> int:
    try:
        if isinstance(value, bool) or value is None:
            raise ValueError
        return int(value)
    except (TypeError, ValueError):
        raise ValueError(f"{field} must be an integer")


def _read_body(handler: BaseHTTPRequestHandler, max_body: int = MAX_BODY) -> dict:
    try:
        length = int(handler.headers.get("Content-Length") or 0)
    except ValueError:
        raise ValueError("Content-Length must be an integer")
    if length < 0:
        raise ValueError("body too large")
    if length > max_body:
        # Drain a moderately oversized body so the client reads this error
        # instead of a broken pipe; anything larger is cut off.
        if length <= 4 * max_body:
            remaining = length
            while remaining > 0:
                chunk = handler.rfile.read(min(65536, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
        raise ValueError(f"body too large (limit {max_body} bytes); nothing was saved")
    raw = handler.rfile.read(length) if length else b""
    if not raw:
        raise ValueError("JSON body required")
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        raise ValueError("body must be JSON")
    if not isinstance(data, dict):
        raise ValueError("body must be a JSON object")
    return data


def _missing(data: dict, *keys: str) -> None:
    missing = [key for key in keys if key not in data or data[key] is None]
    if missing:
        raise ValueError("missing " + ", ".join(missing))


def _require_health_token(handler: BaseHTTPRequestHandler, what: str = "Apple Health import") -> None:
    token = os.environ.get("MACRO_ENGINE_HEALTH_TOKEN", "")
    if not token:
        raise ApiError(503, f"{what} is not configured")
    supplied = handler.headers.get("Authorization", "")
    if not hmac.compare_digest(supplied.encode(), ("Bearer " + token).encode()):
        raise ApiError(401, "invalid sync token")


def handle_request(handler: BaseHTTPRequestHandler, method: str) -> None:
    parsed = urlparse(handler.path)
    path = parsed.path.rstrip("/") or "/"
    qs = parse_qs(parsed.query)
    parts = [p for p in path.split("/") if p]

    if method == "OPTIONS" and path.startswith("/api"):
        _send_empty(handler, 204)
        return

    if path == "/api/meal-planner" and method == "GET":
        params = {key: qs[key][0] for key in ("date", "meal", "mode", "query", "offset", "minutes", "servings") if key in qs}
        with _connect() as con:
            _send_json(handler, 200, meal_planner.next_meal(con, **params))
        return

    if path == "/api/meal-planner" and method == "POST":
        body = _read_body(handler)
        _missing(body, "action", "request_id")
        params = {key: body[key] for key in ("action", "request_id", "recipe_id", "plan_id", "date",
                                              "meal", "servings", "use_prepared", "days") if key in body}
        with _connect() as con:
            _send_json(handler, 200, meal_planner.meal_action(con, **params))
        return

    if method == "GET" and path == "/api/health":
        _send_json(handler, 200, {"ok": True})
        return

    if method == "POST" and path == "/api/import/apple-health":
        _require_health_token(handler)
        body = _read_body(handler)
        with _connect() as con:
            result = health_import.import_metrics(con, body)
        _send_json(handler, 200, result)
        return

    if method == "POST" and path == "/api/import/apple-health/activity":
        _require_health_token(handler)
        body = _read_body(handler, activity.MAX_BODY)
        with _connect() as con:
            try:
                result = activity.import_activity(con, body)
            except activity.ConflictError as exc:
                raise ApiError(409, str(exc))
        _send_json(handler, 200, result)
        return

    # A product page shared from the phone (same token as the Health sync). It
    # only waits to be reviewed; the review screen does the saving.
    if method == "POST" and path == "/api/import/page":
        _require_health_token(handler, "Page import")
        body = _read_body(handler, importer.MAX_PAGE)
        _missing(body, "page")
        key = importer.hold(importer.page_from_payload(body["page"]))
        _send_json(handler, 200, {"review": f"#import={key}"})
        return

    if method == "GET" and len(parts) == 4 and parts[:3] == ["api", "import", "page"]:
        page = importer.held(parts[3])
        if page is None:
            raise ApiError(404, "That page has expired. Share it again.")
        with _connect() as con:
            _send_json(handler, 200, importer.draft(con, page))
        return

    if method == "POST" and path == "/api/import/food":
        body = _read_body(handler)
        _missing(body, "keys")
        with _connect() as con:
            _send_json(handler, 200, importer.save(con, body))
        return

    if method == "POST" and path == "/api/import/link":
        # This makes the server fetch a URL, so other websites may not ask for it.
        if handler.headers.get("Sec-Fetch-Site") in ("cross-site", "same-site"):
            raise ApiError(403, "links can only be imported from the app")
        body = _read_body(handler)
        if not isinstance(body.get("url"), str) or not body["url"].strip():
            raise ValueError("url is required")
        page = importer.fetch(body["url"])
        with _connect() as con:
            _send_json(handler, 200, importer.draft(con, page))
        return

    if method == "GET" and path == "/api/import/apple-health/activity/status":
        # Authenticated so the shortcut can check its header before uploading.
        _require_health_token(handler)
        with _connect() as con:
            _send_json(handler, 200, activity.sync_status(con))
        return

    if method == "POST" and path == "/api/activity/settings":
        body = _read_body(handler)
        with _connect() as con:
            _send_json(handler, 200, activity.update_settings(con, body))
        return

    if method == "POST" and path == "/api/workouts":
        body = _read_body(handler)
        with _connect() as con:
            _send_json(handler, 200, activity.add_manual_workout(con, body))
        return

    if method in ("POST", "DELETE") and len(parts) == 3 and parts[:2] == ["api", "workouts"]:
        workout_id = _as_int(parts[2], "workout_id")
        with _connect() as con:
            if method == "DELETE":
                if not activity.delete_manual_workout(con, workout_id):
                    raise ApiError(404, f"no workout {workout_id}")
                _send_json(handler, 200, {"deleted": True, "workout_id": workout_id})
                return
            body = _read_body(handler)
            updated = activity.update_manual_workout(con, workout_id, body)
        if updated is None:
            raise ApiError(404, f"no workout {workout_id}")
        _send_json(handler, 200, updated)
        return

    if method == "GET" and path == "/api/day":
        with _connect() as con:
            _send_json(handler, 200, _day(con, _query_date(qs)))
        return

    if method == "POST" and path == "/api/day/complete":
        body = _read_body(handler)
        complete = body.get("complete", True)
        if not isinstance(complete, bool):
            raise ValueError("complete must be true or false")
        with _connect() as con:
            _send_json(handler, 200, tracker.set_day_complete(
                con, body.get("date"), complete))
        return

    if method == "GET" and path == "/api/week":
        with _connect() as con:
            _send_json(handler, 200, tracker.week_summary(con, _query_date(qs)))
        return

    if method == "GET" and path == "/api/month":
        with _connect() as con:
            _send_json(handler, 200, tracker.month_summary(con, _query_date(qs)))
        return

    if method == "GET" and path == "/api/settings":
        with _connect() as con:
            week_starts_on = tracker.get_week_start(con)
            meals_per_day = _get_meals_per_day(con)
        _send_json(handler, 200, {
            "week_starts_on": week_starts_on,
            "meals_per_day": meals_per_day,
        })
        return

    if method == "POST" and path == "/api/settings":
        body = _read_body(handler)
        result: dict = {}
        with _connect() as con:
            if "week_starts_on" in body:
                result.update(tracker.set_week_start(con, body["week_starts_on"]))
            if "meals_per_day" in body:
                n = body["meals_per_day"]
                if not isinstance(n, int) or isinstance(n, bool):
                    raise ValueError("meals_per_day must be an integer")
                result.update(_set_meals_per_day(con, n))
        if not result:
            raise ValueError("provide at least one setting: week_starts_on or meals_per_day")
        _send_json(handler, 200, result)
        return

    if method == "POST" and path == "/api/meals":
        body = _read_body(handler)
        items = body.get("items")
        if not isinstance(items, list) or not items:
            raise ValueError("items must be a non-empty list")
        date = body.get("date")
        if date is not None:
            date = tracker._valid_date(date)
        raw_text = body.get("raw_text")
        if raw_text is not None and not isinstance(raw_text, str):
            raise ValueError("raw_text must be a string")
        with _connect() as con:
            _send_json(handler, 200, tracker.log_meal(con, items, date, raw_text, body.get("meal")))
        return

    # Several log rows at once. action: move (needs meal) | duplicate | delete | restore.
    if method == "POST" and path == "/api/log/batch":
        body = _read_body(handler)
        _missing(body, "ids", "action")
        ids, action = body["ids"], body["action"]
        with _connect() as con:
            if action == "move":
                if "meal" not in body:
                    raise ValueError("missing meal")
                result = {"moved": tracker.move_log_entries(con, ids, body["meal"])}
            elif action == "duplicate":
                result = {"entries": tracker.copy_log_entries(con, ids)}
            elif action == "delete":
                result = {"deleted": tracker.delete_log_entries(con, ids)}
            elif action == "restore":
                result = {"entries": tracker.restore_log_entries(con, ids)}
            else:
                raise ValueError("action must be move, duplicate, delete, or restore")
        _send_json(handler, 200, result)
        return

    # The latest day with entries before ?before= (default today): the copy default.
    if method == "GET" and path == "/api/log/last-day":
        before = (qs.get("before") or [None])[0]
        with _connect() as con:
            _send_json(handler, 200, {"date": tracker.last_logged_day(con, before or None)})
        return

    # Copy another day's entries (optionally only some meals) onto a day.
    if method == "POST" and path == "/api/log/copy":
        body = _read_body(handler)
        _missing(body, "from_date")
        with _connect() as con:
            _send_json(handler, 200, tracker.copy_day(
                con, body["from_date"], body.get("to_date"), body.get("meals")))
        return

    if method == "POST" and len(parts) == 3 and parts[:2] == ["api", "log"]:
        log_id = _as_int(parts[2], "log_id")
        body = _read_body(handler)
        amount = {k: body[k] for k in ("grams", "scale") if body.get(k) is not None}
        if "meal" not in body and not amount:
            raise ValueError("missing meal, grams, or scale")
        with _connect() as con:
            updated = None
            if amount:
                # Validate the meal first so a bad one can't leave a half-applied edit.
                if "meal" in body:
                    tracker._meal(body["meal"])
                updated = tracker.set_log_amount(con, log_id, **amount)
                if not updated:
                    raise ApiError(404, f"no log entry {log_id}")
            if "meal" in body:
                moved = tracker.set_log_meal(con, log_id, body["meal"])
                if not moved:
                    raise ApiError(404, f"no log entry {log_id}")
                updated = {**updated, "meal": moved["meal"]} if updated else moved
        _send_json(handler, 200, updated)
        return

    if (method == "POST" and len(parts) == 4 and parts[:2] == ["api", "log"]
            and parts[3] == "duplicate"):
        log_id = _as_int(parts[2], "log_id")
        with _connect() as con:
            entry = tracker.duplicate_log_entry(con, log_id)
        if not entry:
            raise ApiError(404, f"no log entry {log_id}")
        _send_json(handler, 200, entry)
        return

    if method == "DELETE" and len(parts) == 3 and parts[:2] == ["api", "log"]:
        log_id = _as_int(parts[2], "log_id")
        with _connect() as con:
            deleted = tracker.delete_log_entry(con, log_id)
        if not deleted:
            raise ApiError(404, f"no log entry {log_id}")
        _send_json(handler, 200, {"deleted": True, "log_id": log_id})
        return

    # The quick ways to log: usual foods for a meal, My Kitchen, recipes.
    if method == "GET" and path == "/api/picks":
        meal = (qs.get("meal") or [None])[0]
        with _connect() as con:
            _send_json(handler, 200, {
                "usual": kitchen.usual_picks(con, meal, _query_date(qs), _query_limit(qs))})
        return

    if method == "GET" and path == "/api/kitchen":
        with _connect() as con:
            _send_json(handler, 200, {"foods": kitchen.kitchen_list(con, _query_date(qs))})
        return

    # The Kitchen tab: the store's aisles, search over every food, and what's at home.
    if method == "GET" and path == "/api/store":
        with _connect() as con:
            _send_json(handler, 200, store.shop(con))
        return

    if method == "GET" and path == "/api/store/search":
        with _connect() as con:
            _send_json(handler, 200, {"foods": store.search(con, (qs.get("q") or [""])[0])})
        return

    if method == "GET" and path == "/api/store/kitchen":
        with _connect() as con:
            _send_json(handler, 200, {"foods": store.stocked_kitchen(con, _query_date(qs))})
        return

    if (method == "POST" and len(parts) == 4 and parts[:2] == ["api", "foods"]
            and parts[3] == "kitchen"):
        food_id = _as_int(parts[2], "food_id")
        body = _read_body(handler)
        _missing(body, "in_kitchen")
        with _connect() as con:
            food = kitchen.set_kitchen(con, food_id, body["in_kitchen"])
        if not food:
            raise ApiError(404, f"no food {food_id}")
        _send_json(handler, 200, food)
        return

    if method == "GET" and len(parts) == 3 and parts[:2] == ["api", "cookbooks"]:
        name = parts[2]
        if name != "index.html" and not re.fullmatch(r"(?:kory|greg2?)-[a-f0-9]{12}(?:-[0-9]+){5}\.jpg", name):
            raise ApiError(404, "unknown cookbook page")
        file = db.default_db_path().parent / "cookbooks" / name
        if not file.is_file():
            raise ApiError(404, "cookbook page unavailable")
        _send_file(handler, file)
        return

    if method == "GET" and path == "/api/recipes":
        with _connect() as con:
            _send_json(handler, 200, {
                "recipes": kitchen.list_recipes(con),
                "cookbooks_available": (db.default_db_path().parent / "cookbooks/index.html").is_file(),
            })
        return

    if method == "POST" and path == "/api/recipes":
        body = _read_body(handler)
        _missing(body, "name")
        with _connect() as con:
            _send_json(handler, 200, kitchen.create_recipe(
                con, body["name"], body.get("servings", 1), **_recipe_fields(body)))
        return

    if len(parts) == 3 and parts[:2] == ["api", "recipes"] and method in ("GET", "POST", "DELETE"):
        recipe_id = _as_int(parts[2], "recipe_id")
        with _connect() as con:
            if method == "GET":
                result = kitchen.get_recipe(con, recipe_id)
            elif method == "DELETE":
                result = {"deleted": True} if kitchen.delete_recipe(con, recipe_id) else None
            else:
                body = _read_body(handler)
                result = kitchen.update_recipe(
                    con, recipe_id, body.get("name"), body.get("servings"),
                    body.get("remove_item_ids"), **_recipe_fields(body))
        if result is None:
            raise ApiError(404, f"no recipe {recipe_id}")
        _send_json(handler, 200, result)
        return

    if method == "GET" and path == "/api/foods":
        query = (qs.get("q") or [""])[0]
        with _connect() as con:
            _send_json(handler, 200, resolve.search(con, query, _query_limit(qs)))
        return

    if method == "GET" and len(parts) == 3 and parts[:2] == ["api", "foods"]:
        food_id = _as_int(parts[2], "food_id")
        with _connect() as con:
            food = _food_detail(con, food_id)
        if not food:
            raise ApiError(404, f"no food {food_id}")
        _send_json(handler, 200, food)
        return

    if method == "POST" and path == "/api/foods":
        body = _read_body(handler)
        _missing(body, "name", "kcal", "protein_g", "carb_g", "fat_g")
        per_portion = body.get("macros_are_per_portion", False)
        if not isinstance(per_portion, bool):
            raise ValueError("macros_are_per_portion must be true or false")
        with _connect() as con:
            created = tracker.add_food(
                con,
                body["name"],
                body["kcal"],
                body["protein_g"],
                body["carb_g"],
                body["fat_g"],
                body.get("fiber_g"),
                body.get("brand"),
                body.get("store"),
                body.get("portion_label"),
                body.get("portion_grams"),
                per_portion,
                body.get("alias"),
            )
        _send_json(handler, 200, created)
        return

    if method == "POST" and path == "/api/aliases":
        body = _read_body(handler)
        _missing(body, "phrase", "food_id")
        with _connect() as con:
            saved = tracker.add_alias(
                con, body["phrase"], _as_int(body["food_id"], "food_id"),
                body.get("default_grams"),
            )
        _send_json(handler, 200, saved)
        return

    if method == "POST" and path == "/api/targets":
        body = _read_body(handler)
        _missing(body, "kcal", "protein_g", "carb_g", "fat_g")
        with _connect() as con:
            saved = tracker.set_targets(
                con,
                body["kcal"],
                body["protein_g"],
                body["carb_g"],
                body["fat_g"],
                body.get("fiber_g"),
                body.get("effective_date"),
            )
        _send_json(handler, 200, saved)
        return

    # ── Coaching ──
    if method == "GET" and path == "/api/profile":
        with _connect() as con:
            _send_json(handler, 200, coach.get_profile(con))
        return

    if method == "POST" and path == "/api/profile":
        body = _read_body(handler)
        with _connect() as con:
            _send_json(handler, 200, coach.set_profile(con, **body))
        return

    if method == "POST" and path == "/api/metrics":
        body = _read_body(handler)
        allowed = {"date", "weight", "unit", "body_fat_pct", "waist", "hips", "length_unit", "note"}
        extra = set(body) - allowed
        if extra:
            raise ValueError("unknown fields: " + ", ".join(sorted(extra)))
        date = body.pop("date", None)
        with _connect() as con:
            _send_json(handler, 200, coach.log_metrics(con, date, **body))
        return

    if method == "DELETE" and len(parts) == 3 and parts[:2] == ["api", "metrics"]:
        with _connect() as con:
            deleted = coach.delete_metrics(con, parts[2])
        if not deleted:
            raise ApiError(404, f"no metrics on {parts[2]}")
        _send_json(handler, 200, {"deleted": True, "date": parts[2]})
        return

    if method == "GET" and path == "/api/progress":
        with _connect() as con:
            result = coach.progress(con, _query_date(qs))
            result["apple_health_sync"] = health_import.status(con)
            _send_json(handler, 200, result)
        return

    if method == "POST" and path == "/api/plan":
        body = _read_body(handler)
        allowed = {"goal", "rate_pct", "carb_share", "maintenance_kcal", "target_body_fat_pct",
                   "date", "apply", "diet_weeks", "break_weeks", "pace"}
        extra = set(body) - allowed
        if extra:
            raise ValueError("unknown fields: " + ", ".join(sorted(extra)))
        goal = body.pop("goal", "cut")
        body["apply"] = bool(body.get("apply", False))
        with _connect() as con:
            _send_json(handler, 200, coach.plan_targets(con, goal, **body))
        return

    if method == "POST" and path == "/api/checkin":
        body = _read_body(handler)
        flags = body.get("flags") or {}
        if not isinstance(flags, dict):
            raise ValueError("flags must be an object")
        with _connect() as con:
            _send_json(handler, 200, coach.check_in(
                con, body.get("date"), flags=flags, scores=body.get("scores"),
                apply=bool(body.get("apply", False)), effective_date=body.get("effective_date")))
        return

    if method == "GET" and path == "/api/checkins":
        with _connect() as con:
            _send_json(handler, 200, coach.checkin_history(con, _query_limit(qs)))
        return

    if method == "POST" and path == "/api/phase":
        body = _read_body(handler)
        _missing(body, "kind")
        kind = body.pop("kind")
        start = body.pop("start_date", None)
        with _connect() as con:
            _send_json(handler, 200, coach.start_phase(con, kind, start, **body))
        return

    if method == "POST" and path == "/api/high-days":
        body = _read_body(handler)
        with _connect() as con:
            _send_json(handler, 200, coach.plan_high_days(
                con, body.get("high_days", 2), body.get("high_kcal"), body.get("date")))
        return

    if method == "GET" and path == "/api/chains":
        with _connect() as con:
            # 1. Chains imported via ETL scraper (source = 'scrape:<ChainName>')
            scrape_rows = con.execute(
                "SELECT DISTINCT source FROM foods WHERE source LIKE 'scrape:%' ORDER BY source"
            ).fetchall()
            scrape_chains = [r[0].removeprefix("scrape:") for r in scrape_rows]

            # 2. USDA FDC restaurant chain foods — stored as "CHAINNAME, item name".
            #    We detect chains by looking for prefixes that look like brand/chain
            #    names: possessive ('S), multi-word all-caps, or short all-caps
            #    acronyms (≤5 chars).  Requires ≥5 matching items.
            import re as _re

            usda_rows = con.execute("""
                SELECT prefix, COUNT(*) AS cnt
                FROM (
                    SELECT SUBSTR(name, 1, INSTR(name, ',') - 1) AS prefix
                    FROM foods
                    WHERE source IN ('fdc_sr_legacy', 'fdc_survey')
                      AND name LIKE '%,%'
                      AND name GLOB '[A-Z]*'
                )
                GROUP BY prefix
                HAVING cnt >= 5
                ORDER BY cnt DESC
            """).fetchall()

            def _looks_like_chain(prefix: str) -> bool:
                """True if the prefix looks like a restaurant/chain brand name."""
                # Has possessive: "McDONALD'S", "WENDY'S", "T.G.I. FRIDAY'S"
                if _re.search(r"'S$", prefix, _re.IGNORECASE):
                    return True
                # Multi-word all-caps: "BURGER KING", "TACO BELL", "ON THE BORDER"
                if prefix == prefix.upper() and " " in prefix:
                    return True
                # Short all-caps acronym: "KFC" (≤5 chars)
                if prefix == prefix.upper() and len(prefix) <= 5:
                    return True
                return False

            def _titlecase(s: str) -> str:
                """Convert ALL-CAPS chain names to a readable display form.

                Handles:
                - "BURGER KING" → "Burger King"
                - "McDONALD'S" → "McDonald's"
                - "T.G.I. FRIDAY'S" → "T.G.I. Friday's"
                - "KFC" → "KFC" (short all-caps acronyms stay as-is)
                """
                if s == s.upper() and len(s) <= 5 and " " not in s:
                    return s  # Short acronym: keep as-is (KFC, etc.)
                # Replace runs of 2+ uppercase letters with title-cased version
                result = _re.sub(r"[A-Z]{2,}", lambda m: m.group(0).capitalize(), s)
                # Fix possessives: "'S" → "'s"
                result = _re.sub(r"'S\b", "'s", result)
                return result

            usda_chains = [
                _titlecase(r[0]) for r in usda_rows if _looks_like_chain(r[0])
            ]

        # Merge; scrape: chains take priority, then USDA-detected chains
        seen: set[str] = set()
        all_chains: list[str] = []
        for c in scrape_chains + usda_chains:
            key = c.casefold()
            if key not in seen:
                seen.add(key)
                all_chains.append(c)

        _send_json(handler, 200, {"chains": all_chains})
        return

    if method == "POST" and path == "/api/fit-meal":
        body = _read_body(handler)
        _missing(body, "restaurant")
        restaurant = body["restaurant"]
        if not isinstance(restaurant, str) or not restaurant.strip():
            raise ValueError("restaurant must be a non-empty string")
        override = body.get("remaining")
        if override is not None and not isinstance(override, dict):
            raise ValueError("remaining must be an object or null")
        date = body.get("date")
        if date is not None:
            date = tracker._valid_date(date)
        # meals_per_day / meals_left overrides
        mpd = body.get("meals_per_day")
        if mpd is not None:
            if not isinstance(mpd, int) or isinstance(mpd, bool) or mpd < 1:
                raise ValueError("meals_per_day must be a positive integer")
        ml = body.get("meals_left")
        if ml is not None:
            if not isinstance(ml, int) or isinstance(ml, bool) or ml < 1:
                raise ValueError("meals_left must be a positive integer")
        include_treats = bool(body.get("include_treats", False))
        with _connect() as con:
            _send_json(handler, 200, _fit_meal_mod.fit_meal(
                con, restaurant, override, date,
                meals_per_day=mpd,
                meals_left_override=ml,
                include_treats=include_treats,
            ))
        return

    # GET /api/barcode/<code>
    # Queries Open Food Facts and returns normalised food data.
    if method == "GET" and len(parts) == 3 and parts[:2] == ["api", "barcode"]:
        code = parts[2]
        if not code:
            raise ValueError("barcode is required")
        try:
            result = _barcode_mod.lookup(code)
        except Exception:
            traceback.print_exc()
            raise ApiError(502, "barcode lookup failed")
        if result is None:
            raise ApiError(404, "product not found")
        _send_json(handler, 200, result)
        return

    if method == "GET" and not path.startswith("/api"):
        if _serve_static(handler, path):
            return

    raise ApiError(404, "not found")


def _serve_static(handler: BaseHTTPRequestHandler, path: str) -> bool:
    static_dir = getattr(handler, "static_dir", None)
    if static_dir is None:
        return False
    root = Path(static_dir).resolve()
    rel = path.lstrip("/") or "index.html"
    candidate = (root / rel).resolve()
    try:
        inside = os.path.commonpath([root, candidate]) == str(root)
    except ValueError:
        inside = False
    if inside and candidate.is_file():
        _send_file(handler, candidate)
        return True
    # Hashed assets and other real files should 404, not return the shell.
    if "." in Path(rel).name:
        return False
    index = root / "index.html"
    if index.is_file():
        _send_file(handler, index)
        return True
    return False


class _Closing:
    def __init__(self, con):
        self.con = con

    def __enter__(self):
        return self.con

    def __exit__(self, *exc):
        self.con.close()


def _connect():
    return _Closing(db.connect())


def _cors(handler: BaseHTTPRequestHandler) -> None:
    origin = handler.headers.get("Origin")
    if origin:
        handler.send_header("Access-Control-Allow-Origin", origin)
        handler.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        handler.send_header("Access-Control-Allow-Headers", "Content-Type")
        handler.send_header("Vary", "Origin")


def _send_json(handler: BaseHTTPRequestHandler, status: int, payload) -> None:
    if getattr(handler, "_sent", False):
        return
    handler._sent = True  # type: ignore[attr-defined]
    body = json.dumps(payload, allow_nan=False).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    _cors(handler)
    handler.end_headers()
    handler.wfile.write(body)


def _send_empty(handler: BaseHTTPRequestHandler, status: int) -> None:
    if getattr(handler, "_sent", False):
        return
    handler._sent = True  # type: ignore[attr-defined]
    handler.send_response(status)
    handler.send_header("Content-Length", "0")
    _cors(handler)
    handler.end_headers()


def _send_file(handler: BaseHTTPRequestHandler, path: Path) -> None:
    if getattr(handler, "_sent", False):
        return
    handler._sent = True  # type: ignore[attr-defined]
    data = path.read_bytes()
    handler.send_response(200)
    handler.send_header("Content-Type", MIME.get(path.suffix.lower(), "application/octet-stream"))
    handler.send_header("Content-Length", str(len(data)))
    cache = "no-cache" if path.suffix.lower() == ".html" else "public, max-age=3600"
    handler.send_header("Cache-Control", cache)
    handler.end_headers()
    handler.wfile.write(data)


def _dispatch(handler: BaseHTTPRequestHandler, method: str) -> None:
    try:
        handle_request(handler, method)
    except ApiError as exc:
        _send_json(handler, exc.status, {"error": exc.message})
    except ValueError as exc:
        _send_json(handler, 400, {"error": str(exc)})
    except Exception:
        traceback.print_exc()
        _send_json(handler, 500, {"error": "internal error"})


class Handler(BaseHTTPRequestHandler):
    static_dir: Path | None = None

    def do_GET(self):
        _dispatch(self, "GET")

    def do_POST(self):
        _dispatch(self, "POST")

    def do_DELETE(self):
        _dispatch(self, "DELETE")

    def do_OPTIONS(self):
        _dispatch(self, "OPTIONS")

    def log_message(self, fmt, *args):
        if os.environ.get("MACRO_ENGINE_HTTP_QUIET"):
            return
        super().log_message(fmt, *args)


def make_server(host: str, port: int, static_dir: Path | None = None) -> ThreadingHTTPServer:
    class Bound(Handler):
        pass

    Bound.static_dir = static_dir
    httpd = ThreadingHTTPServer((host, port), Bound)
    httpd.daemon_threads = True
    return httpd


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Macro Engine HTTP API and web app")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--static", default=None, help="built web app directory (default: web/dist if present)")
    args = parser.parse_args(argv)
    static = Path(args.static) if args.static else DEFAULT_STATIC
    static_dir = static if static.is_dir() else None
    httpd = make_server(args.host, args.port, static_dir)
    url = f"http://{args.host}:{args.port}"
    print(f"macro-engine API on {url}", flush=True)
    if static_dir:
        print(f"serving {static_dir}", flush=True)
    else:
        print("no web/dist — API only (run the Vite dev server for the app)", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print()
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
