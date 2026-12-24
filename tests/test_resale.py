"""
Tests for Fliply, the reselling assistant.

The sums decide whether someone spends real money, so they are pinned to
exact pennies here. No network and no API key, like the rest of the suite.
"""

from __future__ import annotations

import csv
import json
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.config import Config
from toolkits import resale


class ResaleTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.config = Config.load(workspace=Path(self.tmp.name), dry_run=False)
        self.folder = self.config.workspace / "fliply"
        self.stock = self.folder / "stock.csv"

    def rows(self) -> list[dict]:
        with self.stock.open(newline="", encoding="utf-8") as handle:
            return list(csv.DictReader(handle))

    def settings(self, **changes) -> None:
        self.folder.mkdir(exist_ok=True)
        (self.folder / "settings.json").write_text(json.dumps(changes), encoding="utf-8")

    def deal(self, asking, sold=(90, 95, 100), **kwargs) -> str:
        return resale.evaluate_deal(self.config, asking, list(sold), **kwargs)


class TestEvaluateDeal(ResaleTest):
    def test_buy_shows_every_number(self) -> None:
        # 95 - (12.16 + 0.30) - 8 = 74.54 left before the purchase price.
        result = self.deal(45, postage=8)
        for expected in ("BUY", "£95.00", "£12.46", "£8.00", "£29.54", "£49.69"):
            self.assertIn(expected, result)

    def test_haggle_and_skip(self) -> None:
        self.assertIn("Verdict: HAGGLE", self.deal(55, postage=8))
        self.assertIn("Verdict: SKIP", self.deal(70, postage=8))

    def test_exactly_the_maximum_is_a_buy(self) -> None:
        self.assertIn("Verdict: BUY", self.deal(49.69, postage=8))
        self.assertIn("Verdict: HAGGLE", self.deal(49.70, postage=8))

    def test_cheap_items_need_the_minimum_profit(self) -> None:
        result = self.deal(5, sold=(12, 12, 12), marketplace="vinted")
        self.assertIn("£2.00", result)
        self.assertIn("Verdict: SKIP", result)

    def test_item_that_can_never_profit(self) -> None:
        result = self.deal(0, sold=(5, 5, 5), postage=4)
        self.assertIn("Verdict: SKIP", result)
        self.assertIn("at any price", result)

    def test_too_few_prices_gives_no_verdict(self) -> None:
        result = self.deal(45, sold=(90, 95))
        self.assertIn("Not enough evidence", result)
        self.assertNotIn("Verdict", result)

    def test_one_freak_sale_does_not_move_the_price_but_is_flagged(self) -> None:
        result = self.deal(45, sold=(90, 95, 400))
        self.assertIn("£95.00", result)
        self.assertIn("vary a lot", result)

    def test_edited_fees_are_used(self) -> None:
        self.settings(marketplaces={"ebay": {"fee_percent": 0, "fixed_fee": 0}})
        self.assertIn("£50.00", self.deal(45))
        # Marketplaces left out of the file keep their defaults.
        self.assertIn("Verdict", self.deal(45, marketplace="Vinted"))

    def test_bad_input_is_rejected(self) -> None:
        for kwargs in (
            {"asking": -1},
            {"asking": float("nan")},
            {"asking": 5, "sold": (0, 5, 5)},
            {"asking": 5, "marketplace": "etsy"},
        ):
            with self.subTest(kwargs), self.assertRaises(ValueError):
                self.deal(**kwargs)

    def test_broken_settings_are_reported_not_ignored(self) -> None:
        for text in ("{oops", "[]", '{"min_profit": "lots"}', '{"min_proffit": 5}',
                     '{"marketplaces": {"ebay": {"fee_percent": 128}}}'):
            with self.subTest(text):
                self.folder.mkdir(exist_ok=True)
                (self.folder / "settings.json").write_text(text, encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "settings.json"):
                    self.deal(45)


class TestSettingsFile(ResaleTest):
    def test_creates_once_and_never_overwrites(self) -> None:
        resale.create_resale_settings(self.config)
        path = self.folder / "settings.json"
        self.assertIn("ebay", json.loads(path.read_text(encoding="utf-8"))["marketplaces"])
        self.assertIn("Verdict: BUY", self.deal(45, postage=8))
        path.write_text('{"min_profit": 20}', encoding="utf-8")
        resale.create_resale_settings(self.config)
        self.assertEqual(path.read_text(encoding="utf-8"), '{"min_profit": 20}')


class TestStock(ResaleTest):
    def test_buy_then_sell_records_real_profit(self) -> None:
        resale.add_stock(self.config, "Dyson V8", 45)
        result = resale.record_sale(self.config, 1, 95, "ebay", postage=8)
        self.assertIn("£29.54", result)
        self.assertEqual(self.rows()[0]["profit"], "29.54")

    def test_actual_fees_override_the_estimate_even_when_zero(self) -> None:
        resale.add_stock(self.config, "Lamp", 5)
        resale.record_sale(self.config, 1, 20, "ebay", actual_fees=0)
        self.assertEqual(self.rows()[0]["profit"], "15.00")

    def test_a_loss_is_recorded_as_a_loss(self) -> None:
        resale.add_stock(self.config, "Lamp", 20)
        self.assertIn("-£5.00", resale.record_sale(self.config, 1, 15, "vinted"))

    def test_cannot_sell_twice_or_sell_unknown(self) -> None:
        resale.add_stock(self.config, "Lamp", 5)
        resale.record_sale(self.config, 1, 20, "vinted")
        for item_id in (1, 99):
            with self.subTest(item_id), self.assertRaises(ValueError):
                resale.record_sale(self.config, item_id, 25, "vinted")
        self.assertEqual(self.rows()[0]["sold_for"], "20.00")

    def test_impossible_dates_are_rejected(self) -> None:
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        for bad in (tomorrow, "24/12/2025"):
            with self.subTest(bad), self.assertRaises(ValueError):
                resale.add_stock(self.config, "Lamp", 5, bought_on=bad)
        resale.add_stock(self.config, "Lamp", 5, bought_on="2025-06-10")
        with self.assertRaises(ValueError):
            resale.record_sale(self.config, 1, 20, "vinted", sold_on="2025-06-01")

    def test_dry_run_changes_nothing(self) -> None:
        resale.add_stock(self.config, "Lamp", 5)
        before = self.stock.read_bytes()
        dry = Config.load(workspace=self.config.workspace, dry_run=True)
        for result in (
            resale.add_stock(dry, "Chair", 5),
            resale.record_sale(dry, 1, 20, "vinted"),
            resale.save_listing(dry, "Lamp", "text"),
            resale.create_resale_settings(dry),
        ):
            self.assertTrue(result.startswith("[dry run]"), result)
        self.assertEqual(self.stock.read_bytes(), before)
        self.assertEqual([p.name for p in self.folder.iterdir()], ["stock.csv"])

    def test_survives_a_round_trip_through_a_spreadsheet(self) -> None:
        # Excel adds a byte-order mark, currency symbols and blank rows, and
        # people add their own columns. None of that should lose data.
        self.folder.mkdir()
        self.stock.write_text(
            "\ufeffid,item,bought_for,bought_on,my notes\n"
            '1,Café lamp,"£1,045.00",2025-01-01,loft\n,,,,\n',
            encoding="utf-8",
        )
        resale.add_stock(self.config, "Chair", 5)
        rows = self.rows()
        self.assertEqual([r["id"] for r in rows], ["1", "2"])
        self.assertEqual(rows[0]["my notes"], "loft")
        self.assertIn("£1,050.00", resale.stock_report(self.config))

    def test_unreadable_stock_list_is_never_overwritten(self) -> None:
        self.folder.mkdir()
        self.stock.write_text("something,else\n1,2\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "stock.csv"):
            resale.add_stock(self.config, "Chair", 5)
        self.assertEqual(self.stock.read_text(encoding="utf-8"), "something,else\n1,2\n")


class TestStockReport(ResaleTest):
    def test_empty(self) -> None:
        self.assertIn("empty", resale.stock_report(self.config))

    def test_totals_and_slow_sellers(self) -> None:
        def ago(days: int) -> str:
            return (date.today() - timedelta(days=days)).isoformat()

        resale.add_stock(self.config, "Old clock", 10, bought_on=ago(30))
        resale.add_stock(self.config, "New clock", 7, bought_on=ago(29))
        resale.add_stock(self.config, "Lamp", 5, bought_on=ago(60))
        resale.record_sale(self.config, 3, 20, "vinted")
        result = resale.stock_report(self.config)
        self.assertIn("Total profit: £15.00", result)
        self.assertIn("£17.00", result)
        slow = result.split("Unsold for 30 days or more")[1]
        self.assertIn("Old clock", slow)
        self.assertNotIn("New clock", slow)
        self.assertNotIn("Lamp", slow)

    def test_ambiguous_date_is_flagged_not_guessed(self) -> None:
        self.folder.mkdir()
        self.stock.write_text(
            "id,item,bought_for,bought_on\n1,Lamp,5,03/04/2025\n", encoding="utf-8"
        )
        self.assertIn("YYYY-MM-DD", resale.stock_report(self.config))


class TestListings(ResaleTest):
    def test_saves_without_overwriting_or_escaping(self) -> None:
        resale.save_listing(self.config, "../../Dyson V8!", "first")
        resale.save_listing(self.config, "../../Dyson V8!", "second")
        saved = sorted((self.folder / "listings").iterdir())
        self.assertEqual([p.name for p in saved], ["dyson-v8-2.md", "dyson-v8.md"])
        self.assertEqual(saved[1].read_text(encoding="utf-8"), "first")


class TestAgent(unittest.TestCase):
    def test_fliply_cannot_write_files_directly(self) -> None:
        from agents import build

        agent = build("fliply", Config.load(dry_run=True), client=None)
        names = set(agent.tools.tools)
        self.assertIn("evaluate_deal", names)
        self.assertFalse(names & {"write_file", "write_csv", "send_webhook", "send_email"})


if __name__ == "__main__":
    unittest.main()
