"""
Resale tools: the sums and record-keeping behind the `fliply` agent.

A language model is good at describing a second-hand vacuum cleaner and bad
at arithmetic it can't show. So the split here is strict: the model gathers
the facts and writes the words, and every number a person might spend money
on is worked out below, in exact decimal pennies.

Everything lives in the workspace's `fliply/` folder: `settings.json` (fee
rates and targets the user can edit), `stock.csv`, and `listings/`.
"""

from __future__ import annotations

import csv
import io
import json
import os
import re
from datetime import date
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from statistics import median
from typing import Any

from agentkit.safety import guard_write, resolve_in_workspace
from agentkit.tools import tool
from core.config import Config

SETTINGS = "fliply/settings.json"
STOCK = "fliply/stock.csv"
LISTINGS = "fliply/listings"

PENNY = Decimal("0.01")

# Starting estimates only. Real fees vary by account type, category and
# country, which is why they sit in a file the user is told to check.
DEFAULTS: dict[str, Any] = {
    "currency": "£",
    "min_profit": 10,
    "min_return_percent": 50,
    "haggle_percent": 25,
    "min_sold_prices": 3,
    "slow_after_days": 30,
    "marketplaces": {
        "ebay": {"fee_percent": 12.8, "fixed_fee": 0.30},
        "vinted": {"fee_percent": 0, "fixed_fee": 0},
        "facebook": {"fee_percent": 0, "fixed_fee": 0},
    },
}

COLUMNS = [
    "id", "item", "bought_for", "bought_on",
    "sold_for", "sold_on", "marketplace", "fees", "postage", "profit",
]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _number(value: Any, label: str) -> Decimal:
    """Parse a non-negative number, accepting '£1,045.00' as a spreadsheet writes it."""
    text = re.sub(r"[£$€,\s]", "", str(value))
    try:
        number = Decimal(text)
    except InvalidOperation:
        raise ValueError(f"{label} must be a number, not {value!r}.") from None
    if not number.is_finite() or number < 0:
        raise ValueError(f"{label} must be zero or more, not {value!r}.")
    return number


def _amount(value: Any, label: str) -> Decimal:
    return _number(value, label).quantize(PENNY, ROUND_HALF_UP)


def _show(amount: Decimal, currency: str) -> str:
    return f"{'-' if amount < 0 else ''}{currency}{abs(amount):,.2f}"


def _day(value: str, label: str) -> date:
    """Parse a date. 03/04/2025 is two different days, so only ISO is accepted."""
    try:
        day = date.fromisoformat(value) if value else date.today()
    except ValueError:
        raise ValueError(f"{label} must be a date like 2025-06-30, not {value!r}.") from None
    if day > date.today():
        raise ValueError(f"{label} is in the future: {value}.")
    return day


def _load_settings(config: Config) -> dict[str, Any]:
    """
    Defaults overlaid with the user's file.

    A mistake in the file is an error, never a silent fallback: quietly using
    the default fees would give a confident verdict on the wrong numbers.
    """
    settings = {**DEFAULTS, "marketplaces": dict(DEFAULTS["marketplaces"])}
    path = resolve_in_workspace(config, SETTINGS)
    if path.is_file():
        try:
            changes = json.loads(path.read_text(encoding="utf-8-sig"))
        except ValueError as exc:
            raise ValueError(f"{SETTINGS} is not valid JSON: {exc}") from None
        if not isinstance(changes, dict) or not isinstance(changes.get("marketplaces", {}), dict):
            raise ValueError(f"{SETTINGS} must hold named settings, as in the README.")
        unknown = set(changes) - set(DEFAULTS)
        if unknown:
            raise ValueError(f"{SETTINGS} has unknown settings: {', '.join(sorted(unknown))}.")
        for name, fees in changes.pop("marketplaces", {}).items():
            settings["marketplaces"][name.strip().lower()] = fees
        settings.update(changes)

    for key in DEFAULTS:
        if key not in {"currency", "marketplaces"}:
            settings[key] = _number(settings[key], f"{key} in {SETTINGS}")

    parsed = {}
    for name, fees in settings["marketplaces"].items():
        if not isinstance(fees, dict) or set(fees) != {"fee_percent", "fixed_fee"}:
            raise ValueError(f"{name} in {SETTINGS} needs exactly fee_percent and fixed_fee.")
        percent = _number(fees["fee_percent"], f"{name} fee_percent in {SETTINGS}")
        if percent > 100:
            raise ValueError(f"{name} fee_percent in {SETTINGS} is over 100.")
        parsed[name] = (percent, _number(fees["fixed_fee"], f"{name} fixed_fee in {SETTINGS}"))
    settings["marketplaces"] = parsed
    return settings


def _fees(settings: dict[str, Any], marketplace: str, price: Decimal) -> tuple[str, Decimal]:
    """The tidy marketplace name and its fee on a sale at `price`."""
    name = marketplace.strip().lower()
    if name not in settings["marketplaces"]:
        known = ", ".join(settings["marketplaces"])
        raise ValueError(f"No fees set for {marketplace!r}. Known: {known}. Add it to {SETTINGS}.")
    percent, fixed = settings["marketplaces"][name]
    return name, (price * percent / 100 + fixed).quantize(PENNY, ROUND_HALF_UP)


def _write(path: Path, text: str) -> None:
    """Write via a temporary file, so a crash can't leave half a stock list."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    with temporary.open("w", encoding="utf-8", newline="") as handle:
        handle.write(text)
    os.replace(temporary, path)


def _load_stock(config: Config) -> tuple[list[str], list[dict[str, str]]]:
    """
    Read the stock list as (headers, rows).

    People will open this in a spreadsheet, so a byte-order mark, blank rows
    and extra columns are all fine. A file we can't understand is an error,
    because the next step would be to save over it.
    """
    path = resolve_in_workspace(config, STOCK)
    if not path.is_file():
        return list(COLUMNS), []
    try:
        with path.open(encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            headers = list(reader.fieldnames or [])
            rows = list(reader)
    except UnicodeDecodeError:
        raise ValueError(f"{STOCK} isn't UTF-8. Re-save it as 'CSV UTF-8'.") from None

    missing = {"id", "item", "bought_for", "bought_on"} - set(headers)
    if missing:
        raise ValueError(f"{STOCK} is missing columns: {', '.join(sorted(missing))}.")
    if any(None in row for row in rows):
        raise ValueError(f"{STOCK} has a row with more values than there are columns.")

    rows = [
        {key: (value or "").strip() for key, value in row.items()}
        for row in rows
        if any((value or "").strip() for value in row.values())
    ]
    ids = [row["id"] for row in rows]
    if len(set(ids)) != len(ids) or not all(i.isascii() and i.isdigit() for i in ids):
        raise ValueError(f"Every row in {STOCK} needs its own whole-number id.")
    return headers + [c for c in COLUMNS if c not in headers], rows


def _save_stock(config: Config, headers: list[str], rows: list[dict[str, str]]) -> None:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, headers, restval="", lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    _write(resolve_in_workspace(config, STOCK), buffer.getvalue())


# ---------------------------------------------------------------------------
# Tools
# ---------------------------------------------------------------------------
@tool
def evaluate_deal(
    config: Config,
    asking: float,
    sold_prices: list[float],
    marketplace: str = "ebay",
    postage: float = 0,
) -> str:
    """Work out whether an item is worth buying to resell: BUY, HAGGLE or SKIP.

    Only pass prices that similar items actually SOLD for, taken from the
    user or a file. Never estimate them, and never pass asking prices.

    asking: what the seller wants for the item
    sold_prices: what similar items in similar condition sold for, one entry per sale
    marketplace: where it will be resold, e.g. ebay, vinted or facebook
    postage: postage and packing the reseller pays and the buyer does not
    """
    settings = _load_settings(config)
    asking_price = _amount(asking, "asking")
    post = _amount(postage, "postage")
    prices = sorted(_amount(p, "each sold price") for p in sold_prices)
    if prices and prices[0] == 0:
        raise ValueError("A sold price of zero is not a sale. Leave it out.")
    currency = settings["currency"]
    # Checked before the evidence, so a misspelt marketplace is always reported.
    _fees(settings, marketplace, Decimal(0))

    needed = max(1, int(settings["min_sold_prices"]))
    if len(prices) < needed:
        return (
            f"Not enough evidence: {len(prices)} sold price(s), and at least {needed} are "
            "needed. Ask the user for more sold prices. Do not estimate them."
        )

    sale = Decimal(median(prices)).quantize(PENNY, ROUND_HALF_UP)
    name, fees = _fees(settings, marketplace, sale)
    left = sale - fees - post
    profit = left - asking_price

    # The price must satisfy both targets, so the stricter one wins. Rounded
    # down, because rounding up would miss the target by a penny.
    by_return = left / (1 + settings["min_return_percent"] / 100)
    maximum = min(left - settings["min_profit"], by_return).quantize(PENNY, ROUND_DOWN)

    if maximum < 0:
        verdict, limit = "SKIP", "Not worth buying at any price"
    else:
        limit = f"Most to pay: {_show(maximum, currency)}"
        if asking_price <= maximum:
            verdict = "BUY"
        elif asking_price <= maximum * (1 + settings["haggle_percent"] / 100):
            verdict = "HAGGLE"
        else:
            verdict = "SKIP"

    lines = [
        f"Verdict: {verdict}",
        limit,
        f"Asking price: {_show(asking_price, currency)}",
        f"Likely sale price: {_show(sale, currency)} (middle of {len(prices)} sold prices, "
        f"{_show(prices[0], currency)} to {_show(prices[-1], currency)})",
        f"Fees on {name}: {_show(fees, currency)}",
        f"Postage: {_show(post, currency)}",
        f"Profit at the asking price: {_show(profit, currency)}",
    ]
    if prices[-1] > prices[0] * 2:
        lines.append(
            "Warning: the sold prices vary a lot. Check they are the same model and condition."
        )
    return "\n".join(lines)


@tool
def add_stock(config: Config, item: str, bought_for: float, bought_on: str = "") -> str:
    """Record an item the user has actually bought, and give it an id.

    item: short description
    bought_for: what was paid
    bought_on: purchase date as YYYY-MM-DD; leave empty for today
    """
    item = " ".join(item.split())
    if not item:
        raise ValueError("item needs a description.")
    cost = _amount(bought_for, "bought_for")
    day = _day(bought_on, "bought_on")
    currency = _load_settings(config)["currency"]
    headers, rows = _load_stock(config)

    blocked = guard_write(config, f"add {item!r} at {_show(cost, currency)} to {STOCK}")
    if blocked:
        return blocked

    item_id = max((int(row["id"]) for row in rows), default=0) + 1
    rows.append(
        {"id": str(item_id), "item": item, "bought_for": str(cost), "bought_on": day.isoformat()}
    )
    _save_stock(config, headers, rows)
    return f"Added item {item_id}: {item}, bought for {_show(cost, currency)} on {day}."


@tool
def record_sale(
    config: Config,
    item_id: int,
    sold_for: float,
    marketplace: str,
    postage: float = 0,
    actual_fees: float | None = None,
    sold_on: str = "",
) -> str:
    """Record that a stock item sold, and work out the real profit.

    item_id: the item's id in the stock list
    sold_for: what the buyer paid for the item
    marketplace: where it sold, e.g. ebay, vinted or facebook
    postage: postage and packing the reseller paid and the buyer did not
    actual_fees: the fees really charged, if known; leave out to estimate from the fee rates
    sold_on: sale date as YYYY-MM-DD; leave empty for today
    """
    settings = _load_settings(config)
    currency = settings["currency"]
    headers, rows = _load_stock(config)

    row = next((r for r in rows if int(r["id"]) == item_id), None)
    if row is None:
        raise ValueError(f"No item {item_id} in the stock list.")
    if row.get("sold_for") or row.get("sold_on"):
        raise ValueError(f"Item {item_id} ({row['item']}) is already marked as sold.")

    price = _amount(sold_for, "sold_for")
    post = _amount(postage, "postage")
    day = _day(sold_on, "sold_on")
    if day < _day(row["bought_on"], f"bought_on for item {item_id}"):
        raise ValueError(f"Item {item_id} can't have sold before it was bought ({row['bought_on']}).")

    name, fees = _fees(settings, marketplace, price)
    if actual_fees is not None:
        fees = _amount(actual_fees, "actual_fees")
    profit = price - fees - post - _amount(row["bought_for"], f"bought_for for item {item_id}")

    summary = f"item {item_id} ({row['item']}) as sold for {_show(price, currency)} on {name}"
    outcome = (
        f"Profit: {_show(profit, currency)} after {_show(fees, currency)} "
        f"{'estimated ' if actual_fees is None else ''}fees and {_show(post, currency)} postage."
    )
    blocked = guard_write(config, f"record {summary}")
    if blocked:
        return f"{blocked}\n{outcome}"

    row.update(
        sold_for=str(price), sold_on=day.isoformat(), marketplace=name,
        fees=str(fees), postage=str(post), profit=str(profit),
    )
    _save_stock(config, headers, rows)
    return f"Recorded {summary}. {outcome}"


@tool
def stock_report(config: Config) -> str:
    """Summarise the stock list: unsold items, money tied up, profit so far and slow sellers."""
    settings = _load_settings(config)
    currency = settings["currency"]
    _, rows = _load_stock(config)
    if not rows:
        return "The stock list is empty."

    tied_up = earned = Decimal(0)
    unsold, slow, problems = [], [], []
    sold = 0
    for row in rows:
        label = f"{row['id']}. {row['item']}"
        try:
            if row.get("sold_for") or row.get("sold_on"):
                # Profit may be negative, so take the sign off before parsing.
                text = row.get("profit", "")
                amount = _amount(text.replace("-", "", 1), "profit")
                earned += -amount if "-" in text else amount
                sold += 1
                continue
            cost = _amount(row["bought_for"], "bought_for")
        except ValueError as exc:
            problems.append(f"{label}: left out of the totals. {exc}")
            continue

        tied_up += cost
        line = f"{label}, bought for {_show(cost, currency)}"
        unsold.append(line)
        try:
            if not row["bought_on"]:
                raise ValueError("bought_on is empty.")
            age = (date.today() - _day(row["bought_on"], "bought_on")).days
        except ValueError as exc:
            problems.append(f"{label}: age unknown. {exc} Use YYYY-MM-DD.")
            continue
        if age >= settings["slow_after_days"]:
            slow.append(f"{line}, {age} days ago")

    lines = [
        f"Sold: {sold}. Total profit: {_show(earned, currency)}",
        f"Unsold: {len(unsold)}. Money tied up: {_show(tied_up, currency)}",
        *unsold,
    ]
    if slow:
        lines += ["", f"Unsold for {settings['slow_after_days']} days or more:", *slow]
    if problems:
        lines += ["", f"Needs fixing in {STOCK}:", *problems]
    return "\n".join(lines)


@tool
def save_listing(config: Config, item: str, text: str) -> str:
    """Save a ready-to-paste marketplace listing. Never overwrites an earlier one.

    item: short item name, used for the filename
    text: the full listing
    """
    slug = re.sub(r"[^a-z0-9]+", "-", item.lower()).strip("-")[:60] or "listing"
    path, number = f"{LISTINGS}/{slug}.md", 2
    while resolve_in_workspace(config, path).exists():
        path, number = f"{LISTINGS}/{slug}-{number}.md", number + 1

    blocked = guard_write(config, f"save a listing to {path}")
    if blocked:
        return blocked
    _write(resolve_in_workspace(config, path), text)
    return f"Saved the listing to {path}."


@tool
def create_resale_settings(config: Config) -> str:
    """Create the editable file of fee rates and profit targets, if there isn't one yet."""
    path = resolve_in_workspace(config, SETTINGS)
    if path.exists():
        return f"{SETTINGS} already exists, so it was left alone."
    blocked = guard_write(config, f"create {SETTINGS}")
    if blocked:
        return blocked
    _write(path, json.dumps(DEFAULTS, indent=2, ensure_ascii=False) + "\n")
    return f"Created {SETTINGS}. The fee rates are estimates; the user should check them."
