"""Product pages into reviewable foods. No network: lookups are patched."""
import importlib.util
import json
import plistlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from macro_engine import db, importer, resolve, tracker

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("build_kitchen_shortcut", ROOT / "scripts/build_kitchen_shortcut.py")
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)

URL = "https://shop.example/products/bagel"
# As a Canadian bakery's page reads, daily values and all.
CANADIAN = """18 g of protein. 2x the protein (per serving) to give you more.
Nutrition Facts\nPortions\nPer 1 bagel\n(90 g)\ndaily value\nCalories\n230\nFat\n2 g\n3 %\ndaily value
Saturated\n0.5 g\n3 %\nTrans\n0 g\nCarbohydrate\n37 g\nFibre\n3 g\n11 %\nSugars\n5 g\nProtein\n18 g\nSodium\n310 mg"""
UK = """Nutritionals\n100g\n60g\nEnergy (kj)\n1624\n974\nEnergy (kcal)\n389\n233\nFat\n17g\n10g
Of which saturates\n9.3g\n5.6g\nCarbohydrate\n34g\n20g\nFibre\n2.0g\n1.2g\nProtein\n35g\n21g"""
OFF = {"name": "Bagel", "brand": "Baker", "kcal": 255.0, "protein_g": 20.0, "carb_g": 41.0, "fat_g": 2.2,
       "fiber_g": 3.0, "portion_label": "1 bagel (90 g)", "portion_grams": 90.0, "barcode": "068721378822"}


def page(text="", product=None, url=URL, h1="Bagel"):
    ld = [json.dumps({"@type": "Product", **product})] if product else []
    return {"url": url, "title": "Bagel | Shop", "h1": h1, "meta": {}, "ld": ld, "text": text}


class LabelTest(unittest.TestCase):
    def macros(self, text):
        label = importer.read_label(text)
        return tuple(label[k] for k in ("kcal", "protein_g", "carb_g", "fat_g", "fiber_g"))

    def test_canadian_label(self):
        self.assertEqual(self.macros(CANADIAN), (230, 18, 37, 2, 3))
        label = importer.read_label(CANADIAN)
        self.assertEqual((label["basis"], label["portion_label"], label["portion_grams"]), ("portion", "1 bagel", 90))

    def test_two_column_label_reads_the_first_column_and_prefers_kcal(self):
        self.assertEqual(self.macros(UK), (389, 35, 34, 17, 2))
        label = importer.read_label(UK)
        self.assertEqual((label["basis"], label["portion_grams"]), ("100g", 60))

    def test_numbers_before_their_names(self):
        self.assertEqual(self.macros("200 calories, 21g protein, 20g carbs, 4g fat")[:4], (200, 21, 20, 4))

    def test_missing_rows_stay_missing(self):
        label = importer.read_label("Nutrition Facts Serving Size 1 bar (60 g) Calories 200 Protein 21 g")
        self.assertIsNone(label["carb_g"])
        self.assertIsNone(label["fat_g"])

    def test_prose_is_not_a_label(self):
        self.assertIsNone(importer.read_label("Low in calories and full of energy. Only 3 left! Rated 4.8"))

    def test_barcodes(self):
        self.assertEqual(importer._gtin("00068721378822"), "068721378822")
        self.assertIsNone(importer._gtin("15060811383244"))  # a case of bars
        self.assertIsNone(importer._gtin("068721378823"))    # bad check digit


class DraftTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.con = db.connect(Path(tmp.name) / "t.db")
        self.addCleanup(self.con.close)
        self.lookup = patch.object(importer._barcode, "lookup", return_value=None).start()
        self.addCleanup(patch.stopall)

    def test_page_label_wins_and_needs_no_lookup(self):
        d = importer.draft(self.con, page(CANADIAN, {"name": "Bagel®", "gtin12": "068721378822"}))
        self.assertEqual((d["name"], d["source"], d["missing"]), ("Bagel", "page", []))
        self.lookup.assert_not_called()

    def test_structured_data(self):
        d = importer.draft(self.con, page("", {"name": "Bagel", "nutrition": {
            "@type": "NutritionInformation", "servingSize": "1 bagel (90 g)", "calories": "230 calories",
            "proteinContent": "18 g", "carbohydrateContent": "37 g", "fatContent": "2 g"}}))
        self.assertEqual((d["kcal"], d["fat_g"], d["portion_grams"], d["missing"]), (230, 2, 90, []))

    def test_barcode_fills_in_for_a_page_without_a_label(self):
        self.lookup.return_value = OFF
        d = importer.draft(self.con, page("Tasty.", {"name": "Bagel", "gtin12": "068721378822"}))
        self.assertEqual((d["source"], d["kcal"], d["basis"]), ("openfoodfacts", 255, "100g"))

    def test_nothing_found_is_said_not_guessed(self):
        self.lookup.side_effect = OSError
        d = importer.draft(self.con, page("Tasty.", {"name": "Bagel", "gtin12": "068721378822"}))
        self.assertIsNone(d["source"])
        self.assertEqual(d["missing"], ["kcal", "protein_g", "carb_g", "fat_g", "portion_grams"])

    def test_related_products_are_ignored(self):
        p = page("", {"name": "Bagel"})
        p["ld"].insert(0, json.dumps({"@type": "Product", "name": "Rye loaf", "gtin12": "068721378822"}))
        d = importer.draft(self.con, p)
        self.assertEqual((d["name"], d["barcode"]), ("Bagel", None))

    def save(self, d):
        return importer.save(self.con, {**d, "macros_are_per_portion": d["basis"] == "portion"})

    def test_saved_once_in_the_kitchen_and_found_again(self):
        d = importer.draft(self.con, page(CANADIAN, {"name": "Bagel", "gtin12": "068721378822"}))
        food = self.save(d)
        self.assertEqual((food["in_kitchen"], food["kcal"], food["usual"]["kcal"]), (1, 255.6, 230))
        self.assertEqual(self.save(d)["id"], food["id"])
        # the same page with ad tracking, another shop's page, and a scan
        for again in (page(CANADIAN, url=URL + "/?utm_source=mail"),
                      page("", {"name": "Bagel", "gtin12": "068721378822"}, url="https://other.example/b")):
            self.assertEqual(importer.draft(self.con, again)["existing"]["id"], food["id"])
        self.assertEqual(resolve.lookup_alias(self.con, "0068721378822")[0]["id"], food["id"])

    def test_finds_a_food_scanned_earlier(self):
        fid = tracker.add_food(self.con, "Bagel", 255, 20, 41, 2, alias="068721378822")["food_id"]
        d = importer.draft(self.con, page(CANADIAN, {"name": "Bagel", "gtin12": "068721378822"}))
        self.assertEqual(d["existing"]["id"], fid)


    def test_same_name_is_offered_not_assumed(self):
        fid = tracker.add_food(self.con, "Dempster's Protein Bagel", 255, 20, 41, 2, brand="Dempster's")["food_id"]
        p = page(CANADIAN, {"name": "Dempster’s® PROTEIN Bagel", "brand": "Dempster’s®", "gtin12": "068721378822"})
        d = importer.draft(self.con, p)
        self.assertIsNone(d["existing"])
        self.assertEqual(d["similar"]["id"], fid)
        food = importer.save(self.con, {"food_id": fid, "keys": d["keys"]})
        self.assertEqual((food["id"], food["in_kitchen"], food["kcal"]), (fid, 1, 255))
        self.assertEqual(importer.draft(self.con, p)["existing"]["id"], fid)

    def test_finds_open_food_facts_foods_by_barcode(self):
        fid = tracker.add_food(self.con, "Bagel", 255, 20, 41, 2)["food_id"]
        self.con.execute("UPDATE foods SET source='off', source_id='068721378822' WHERE id=?", (fid,))
        d = importer.draft(self.con, page(CANADIAN, {"name": "Bagel", "gtin12": "068721378822"}))
        self.assertEqual(d["existing"]["id"], fid)

    def test_incomplete_food_is_refused(self):
        with self.assertRaisesRegex(ValueError, "missing kcal"):
            importer.save(self.con, {"name": "Bagel", "keys": ["link:x"]})


class FetchTest(unittest.TestCase):
    def test_private_addresses_are_refused(self):
        for url in ("http://127.0.0.1/", "http://192.168.1.1", "http://100.100.1.1/", "http://169.254.169.254/x",
                    "http://[::1]/", "http://localhost:8787/api/day"):
            with self.subTest(url), self.assertRaisesRegex(ValueError, "private network"):
                importer.fetch(url)

    def test_a_redirect_cannot_lead_inside(self):
        class Response:
            status = 302
            def getheader(self, name): return "http://127.0.0.1/" if name == "Location" else None
        real = importer._HTTP.request
        with patch.object(importer._HTTPS, "request"), \
             patch.object(importer._HTTPS, "getresponse", return_value=Response()), \
             patch.object(importer._HTTP, "request", real), \
             self.assertRaisesRegex(ValueError, "private network"):
            importer.fetch("https://shop.example/x")

    def test_blocked_shops_say_what_to_do(self):
        with patch.object(importer, "_get", return_value=(403, "text/html", URL, b"")), \
             self.assertRaisesRegex(ValueError, "Open it in Safari"):
            importer.fetch(URL)


class ShortcutTest(unittest.TestCase):
    def test_structure(self):
        flow = builder.build("https://example.test")
        self.assertEqual(plistlib.loads(builder.health.serialize(flow)), flow)
        actions = flow["WFWorkflowActions"]
        seen = set()
        for a in actions:  # every referenced output comes from an earlier action
            refs = json.dumps(a["WFWorkflowActionParameters"])
            for uuid in [x["WFWorkflowActionParameters"]["UUID"] for x in actions]:
                if f'"OutputUUID": "{uuid}"' in refs:
                    self.assertIn(uuid, seen)
            seen.add(a["WFWorkflowActionParameters"]["UUID"])
        question = flow["WFWorkflowImportQuestions"][0]
        self.assertIn("PASTE_YOUR", actions[question["ActionIndex"]]["WFWorkflowActionParameters"]["WFTextActionText"])
        self.assertEqual(flow["WFWorkflowInputContentItemClasses"], ["WFSafariWebPageContentItem"])


if __name__ == "__main__":
    unittest.main()
