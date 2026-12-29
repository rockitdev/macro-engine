"""The Kitchen tab's store: aisles, shopper names, search, and what's at home."""

import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from macro_engine import db, http_api, kitchen, store, tracker


def add(con, name, source="fdc_sr_legacy", source_id=None, brand=None, kcal=100, portions=()):
    fid = con.execute("INSERT INTO foods (name, source, source_id, brand) VALUES (?, ?, ?, ?) RETURNING id",
                      (name, source, source_id, brand)).fetchone()[0]
    con.execute("INSERT INTO food_nutrients (food_id, kcal, protein_g, carb_g, fat_g, fiber_g) "
                "VALUES (?, ?, 10, 5, 3, 1)", (fid, kcal))
    for label, grams in portions:
        con.execute("INSERT INTO portions (food_id, label, grams) VALUES (?, ?, ?)", (fid, label, grams))
    return fid


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.tmp.name) / "test.db")
        self.con = db.connect(self.path)
        c = self.con
        self.banana = add(c, "Bananas, raw", source_id="173944",
                          portions=[("1 cup, mashed", 225), ("1 medium", 118)])
        self.beans = add(c, "Beans, snap, green, raw", source_id="169961", portions=[("1 cup 1/2\" pieces", 100)])
        self.obscure = add(c, "Seal, bearded, meat, raw", source_id="999999")
        self.buns = add(c, "Compliments Hamburger Buns", "manual", brand="Compliments", portions=[("bun", 45)])
        self.pizza = add(c, "PIZZA HUT 12\" Pepperoni Pizza", source_id="888888")
        self.quest = add(c, "S'MORES &amp; CREAM", "off", "q1", "Quest", portions=[("1 bar", 60)])
        self.quest_twin = add(c, "Cream S'mores protein bar", "off", "q2", "Quest", portions=[("1 bar", 60)])
        self.foreign = add(c, "Proteinriegel", "off", "q3", "dm", portions=[("1 bar", 60)])
        db.rebuild_fts(c)
        c.commit()

    def tearDown(self):
        self.con.close()
        self.tmp.cleanup()

    def shelf(self, aisle):
        return [f["id"] for a in store.shop(self.con)["aisles"] if a["id"] == aisle for f in a["foods"]]

    def test_staples_carry_shopper_names_and_an_everyday_amount(self):
        produce = {f["id"]: f for a in store.shop(self.con)["aisles"] if a["id"] == "produce" for f in a["foods"]}
        self.assertEqual(produce[self.beans]["label"], "Green beans")
        self.assertEqual(produce[self.banana]["usual"]["item"], {"qty": 1, "unit": "1 medium"})
        self.assertEqual(produce[self.banana]["place"], "counter")
        self.assertEqual(produce[self.beans]["place"], "fridge")

    def test_only_shoppable_foods_are_on_the_floor(self):
        ids = {f["id"] for a in store.shop(self.con)["aisles"] for f in a["foods"]}
        self.assertNotIn(self.obscure, ids)
        self.assertNotIn(self.foreign, ids)
        self.assertEqual(len(ids & {self.quest, self.quest_twin}), 1)  # same bar, worded twice

    def test_logged_foods_are_regulars_but_restaurant_meals_are_not(self):
        tracker.log_meal(self.con, [{"food_id": self.buns, "qty": 2, "unit": "bun"},
                                    {"food_id": self.pizza, "grams": 200}])
        tracker.log_meal(self.con, [{"food_id": self.buns, "qty": 2, "unit": "bun"},
                                    {"food_id": self.foreign, "qty": 1, "unit": "1 bar"}])
        regulars = store.shop(self.con)["regulars"]
        self.assertEqual([f["id"] for f in regulars], [self.buns, self.foreign])
        self.assertEqual(regulars[0]["usual"]["item"], {"qty": 2.0, "unit": "bun"})
        self.assertIn(self.foreign, self.shelf("protein"))

    def test_aisles_and_places(self):
        cases = {
            "Pub Style Breaded Chicken Burgers": ("meat", "fridge"),
            "Apples, honeycrisp, with skin, raw": ("produce", "counter"),
            "ONE Bar Reese's Peanut Butter Lovers": ("protein", "pantry"),
            "Kirkland Three-Berry Blend (frozen)": ("frozen", "freezer"),
            "Compliments Hamburger Buns": ("bakery", "counter"),
            "Mayonnaise, light": ("sauces", "fridge"),
            "Something nobody has heard of": ("homemade", "fridge"),
        }
        for name, expected in cases.items():
            food = {"name": name, "source": "manual"}
            aisle = store.aisle_for(food)
            self.assertEqual((aisle, store.place_for(food, aisle)), expected, name)

    def test_every_staple_is_in_a_real_aisle_once(self):
        lines = [l for block in store.STOCK.values() for l in block.split("\n") if l.strip()]
        self.assertEqual(len(lines), len(store._STOCK))  # no id shelved twice
        self.assertLessEqual(set(store.STOCK), {a for a, _ in store.AISLES})

    def test_search_finds_shopper_names_and_everything_else(self):
        self.assertEqual(store.search(self.con, "green beans")[0]["id"], self.beans)
        self.assertEqual(store.search(self.con, "seal")[0]["id"], self.obscure)
        self.assertEqual(store.search(self.con, "s'mores")[0]["label"], "S'mores & cream")
        self.assertEqual(store.search(self.con, "  '\"* "), [])

    def test_home_shelves(self):
        kitchen.set_kitchen(self.con, self.pizza, True)
        kitchen.set_kitchen(self.con, self.banana, True)
        tracker.log_meal(self.con, [{"food_id": self.banana, "grams": 100}])
        self.assertEqual([(f["id"], f["times"]) for f in store.stocked_kitchen(self.con)],
                         [(self.banana, 1), (self.pizza, 0)])

    def test_deleted_recipe_leaves_the_store(self):
        rid = kitchen.create_recipe(self.con, "Chili", 2, [{"food_id": self.beans, "grams": 100}])["food_id"]
        self.assertIn(rid, self.shelf("homemade"))
        kitchen.delete_recipe(self.con, rid)
        self.assertNotIn(rid, self.shelf("homemade"))

    def test_http_routes(self):
        os.environ.update(MACRO_ENGINE_HTTP_QUIET="1", MACRO_ENGINE_DB=self.path)
        self.addCleanup(os.environ.pop, "MACRO_ENGINE_DB", None)
        kitchen.set_kitchen(self.con, self.banana, True)
        httpd = http_api.make_server("127.0.0.1", 0)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)

        def get(path):
            with urllib.request.urlopen(f"http://127.0.0.1:{httpd.server_address[1]}{path}") as r:
                return json.load(r)
        self.assertEqual(get("/api/store")["searchable"], 8)
        self.assertEqual(get("/api/store/search?q=green%20beans")["foods"][0]["id"], self.beans)
        self.assertEqual([f["id"] for f in get("/api/store/kitchen")["foods"]], [self.banana])


if __name__ == "__main__":
    unittest.main()
