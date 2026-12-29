"""The Store: a browsable grocery floor over the food database.

USDA carries ~14k foods under names nobody shops by ("Beans, snap, green, raw").
STOCK is a hand-picked shelf of staples with shopper names, keyed by SR Legacy
source_id: that dataset is final, so the ids don't move between ETL runs.
A staple missing from the database is left off the shelf.

Every food, stocked or not, gets an aisle (where a store shelves it) and a
place (where it lives at home). Both are worked out from the name on read;
nothing is stored.
"""

import datetime as _dt
import html
import re
import sqlite3

from . import kitchen, resolve, tracker

AISLES = [
    ("produce", "Fruit & veg"),
    ("dairy", "Dairy & eggs"),
    ("meat", "Meat & fish"),
    ("bakery", "Bakery"),
    ("grains", "Grains & cereal"),
    ("cans", "Cans & beans"),
    ("nuts", "Nuts & spreads"),
    ("sauces", "Oils, sauces & baking"),
    ("protein", "Protein bars & powder"),
    ("snacks", "Snacks & sweets"),
    ("frozen", "Frozen"),
    ("drinks", "Drinks"),
    ("homemade", "Homemade & meals"),
]

# aisle -> "source_id|shopper name[|portion to show, when the default is odd]"
STOCK = {
    "produce": """
        173944|Bananas|medium
        168203|Apples
        169097|Oranges
        167762|Strawberries|1 cup, halves
        171711|Blueberries|1 cup
        167755|Raspberries|1 cup
        174683|Grapes|1 cup
        171719|Cherries|1 cup, with
        169928|Peaches
        169118|Pears
        168153|Kiwis|1 fruit
        169910|Mangoes|1 fruit
        169124|Pineapple|1 cup, chunks
        167765|Watermelon|1 cup, diced
        169092|Cantaloupe|1 cup, cubes
        174673|Grapefruit
        167746|Lemons
        168155|Limes
        171705|Avocados|1 avocado
        170457|Tomatoes
        168462|Baby spinach|1 cup
        169247|Romaine lettuce|1 cup
        168421|Kale|1 cup
        170379|Broccoli|1 cup chopped
        169986|Cauliflower|1 cup chopped
        170393|Carrots
        168568|Baby carrots
        168409|Cucumber|0.5 cup
        170108|Red peppers
        170427|Green peppers
        170000|Onions
        169230|Garlic|clove
        170026|Potatoes
        168482|Sweet potatoes
        169251|White mushrooms|1 cup, pieces
        168389|Asparagus|1 cup
        169988|Celery
        169291|Zucchini
        169961|Green beans|1 cup
        169998|Corn on the cob
        169975|Cabbage|1 cup, chopped
        170383|Brussels sprouts|1 cup
    """,
    "dairy": """
        171287|Eggs|1 large
        172183|Egg whites|1 large
        171265|Whole milk|1 cup
        171267|2% milk|1 cup
        170872|1% milk|1 cup
        171269|Skim milk|1 cup
        174832|Almond milk, unsweetened|1 cup
        170894|Greek yogurt, 0%|1 container
        170903|Greek yogurt, 2%|1 container
        171284|Plain yogurt|1 container
        172182|Cottage cheese, 2%|4 oz
        173417|Cottage cheese, 1%|4 oz
        173414|Cheddar|1 slice
        171292|Light cheddar|1 slice
        170847|Mozzarella|1 oz
        171247|Grated parmesan|1 tbsp
        173420|Feta|1 oz
        171251|Swiss cheese|1 slice
        173418|Cream cheese|1 tbsp
        172207|Fat-free cream cheese|1 tbsp
        173410|Salted butter|1 tbsp
        173430|Unsalted butter|1 tbsp
        171257|Sour cream|1 tbsp
        171255|Half and half|1 fl oz
    """,
    "meat": """
        171077|Chicken breast|4 oz
        173627|Chicken thighs|4 oz
        171116|Ground chicken|4 oz
        172850|Lean ground turkey|4 oz
        171790|Extra lean ground beef|4 oz
        174030|Lean ground beef|4 oz
        174036|Regular ground beef|4 oz
        174763|Sirloin steak|4 oz
        173380|Rib eye steak|4 oz
        168249|Pork tenderloin|4 oz
        168263|Pork chops|4 oz
        168277|Bacon
        173863|Sliced ham|1 slice
        172941|Sliced turkey breast|1 slice
        174603|Salami|1 oz
        171631|Italian sausage|1 link
        172968|Hot dogs|1 serving
        175167|Salmon|3 oz
        171955|Cod|3 oz
        175176|Tilapia|1 fillet
        175179|Shrimp|3 oz
        174291|Firm tofu
    """,
    "bakery": """
        172688|Whole wheat bread|1 slice
        167532|White bread|1 slice
        168013|Multigrain bread|1 slice
        174899|Plain bagels
        175063|English muffins|1 muffin
        175037|Flour tortillas|1 tortilla
        174081|Whole wheat tortillas|1 tortilla
        175036|Corn tortillas|1 tortilla
        174916|Whole wheat pita|1 pita, large
        172796|Hamburger buns|1 roll
    """,
    "grains": """
        173904|Rolled oats
        171661|Instant oatmeal|1 packet
        168877|White rice|1 cup
        169703|Brown rice|1 cup
        168874|Quinoa|1 cup
        169736|Pasta|1 cup spag
        169738|Whole wheat pasta|1 cup spag
        169699|Couscous|1 cup
        173884|Cheerios|1 cup
        174648|Corn flakes|1 cup
        171646|Granola|1 cup
    """,
    "cans": """
        173709|Light tuna in water|3 oz
        175158|White tuna in water|3 oz
        175188|Black beans|1 cup
        173800|Chickpeas
        173741|Kidney beans|1 cup
        172420|Dry lentils|1 cup
        170051|Diced tomatoes|1 cup
        170054|Tomato sauce|1 cup
        169216|Canned corn|1 cup
        174536|Chicken broth|1 cup
        172882|Tomato soup
        168558|Dill pickles|1 spear
        169094|Black olives|1 tbsp
        169096|Green olives|1 olive
    """,
    "nuts": """
        174266|Peanut butter|2 tbsp
        168588|Almond butter|1 tbsp
        170567|Almonds|1 oz
        170162|Cashews|1 oz
        170187|Walnuts|1 oz
        170184|Pistachios|1 oz
        174262|Roasted peanuts|1 oz
        170554|Chia seeds|1 oz
        170556|Pumpkin seeds|1 oz
        169641|Strawberry jam|1 tbsp
        174289|Hummus|1 tbsp
    """,
    "sauces": """
        171413|Olive oil|1 tablespoon
        172336|Canola oil|1 tbsp
        171412|Coconut oil|1 tbsp
        168556|Ketchup|1 tbsp
        172234|Yellow mustard|1 tsp
        171009|Mayonnaise|1 tbsp
        173594|Light mayonnaise|1 tablespoon
        173592|Ranch dressing|1 tablespoon
        171019|Italian dressing|1 tbsp
        174523|BBQ sauce|1 tbsp
        174527|Hot sauce|1 tsp
        174277|Soy sauce|1 tbsp
        174524|Salsa|2 tbsp
        169640|Honey|1 tbsp
        169661|Maple syrup|1 tbsp
        169655|White sugar|1 tsp
        168833|Brown sugar|1 tsp
        168894|All-purpose flour|1 cup
    """,
    "protein": """
        173180|Whey protein powder
        173177|Whey isolate powder
        173181|Soy protein powder|1 scoop
    """,
    "snacks": """
        169677|Potato chips|1 oz
        168116|Tortilla chips|10 chips
        167555|Pretzels|1 oz
        167959|Air-popped popcorn|1 cup
        168855|Rice cakes|1 cake
        167542|Granola bars|1 bar
        167536|Beef jerky|1 oz
        172749|Whole wheat crackers|1 serving
        168165|Raisins|1 small box
        168191|Medjool dates|1 date
        173941|Dried apricots|1 half
        170273|Dark chocolate|1 oz
    """,
    "frozen": """
        173950|Frozen blueberries|1 cup
        168173|Frozen strawberries|1 cup
        170016|Frozen peas
        170471|Frozen mixed veg
        169968|Frozen broccoli|1 cup
        168410|Edamame|1 cup
        168442|French fries
        170317|Cheese pizza|1 serving
        172096|Pepperoni pizza|0.25
        167516|Frozen waffles|1 waffle
        167575|Vanilla ice cream|1 serving
    """,
    "drinks": """
        171890|Coffee|6 fl oz
        171917|Green tea|1 cup
        173227|Black tea|1 fl oz
        169100|Orange juice|1 cup
        167771|Apple juice|1 cup
        174852|Cola|1 can
    """,
}

# Imported bars worth browsing: the Open Food Facts import is worldwide, so the
# aisle keeps to brands stocked in Canada and the US. Search still finds the rest.
_BAR_BRANDS = {
    "quest", "grenade", "barebells", "kirkland", "kirkland signature", "rxbar",
    "nature valley", "pure protein", "built", "trubar", "perfect bar",
    "optimum nutrition", "kind", "be-kind", "iq bar", "think!", "simplyprotein",
    "simply protein", "robert irvine's fit crunch", "premier protein",
    "power crunch", "gomacro", "fulfil", "clif bar", "builders protein", "aloha",
}


def _parse_stock() -> dict[str, tuple[str, str, str | None, int]]:
    out: dict[str, tuple[str, str, str | None, int]] = {}
    for aisle, lines in STOCK.items():
        for line in filter(None, map(str.strip, lines.splitlines())):
            source_id, label, *portion = line.split("|")
            out[source_id] = (aisle, label, portion[0] if portion else None, len(out))
    return out


_STOCK = _parse_stock()

# First match wins, so the order matters: "peanut butter protein bar" is a bar,
# "chicken burger" is meat, "hamburger buns" is bakery.
_RULES = [(aisle, re.compile(rf"\b(?:{words})", re.I)) for aisle, words in [
    ("homemade", r"ryan's|homemade|overnight oats|creami|sloppy joe|matt west|j\.newtrition|"
                 r"sandwich,|with .* sauce"),
    ("frozen", r"frozen(?! concentrate)|ice cream|popsicle|sorbet|waffle"),
    ("protein", r"protein (?:bar|bite|powder|ball|cookie|brownie|crunch)|whey|casein|probites?\b|"
                r"protein \w+ bar|one bar|carb killa|fibre4|creatine"),
    ("bakery", r"breads?\b|(?<!meat )(?:loaf|loaves)\b|bagel|buns?\b|roll(?:s)?,|tortilla(?!s? chip)|pita|english muffin|muffin|croissant|naan|wraps?\b"),
    ("drinks", r"coffee|tea,|teas?\b|juice|beverage|soda|cola|water,|beer|wine|energy drink"),
    ("nuts", r"peanut|pbfit|pb&me|almond(?! milk)|cashew|walnut|pecan|pistachio|nuts,|seeds|nutella|jam|jelly|hummus"),
    ("cans", r"canned|soup|broth|beans,|chickpea|lentil|pickle|olives"),
    ("snacks", r"chips?\b|tostitos|pretzel|popcorn|crackers?|cookies?|biscuit|candy|candies|chocolate|"
               r"brownie|granola bar|cereal bar|soft baked bar|bar\b|cake|truffle|jerky|raisin|dried"),
    ("sauces", r"ketchup|catsup|mustard|mayo|dressing|sauce|salsa|oil\b|vinegar|syrup|honey\b|"
               r"sugar|sweetener|splenda|stevia|flour|cocoa|baking|spice|pudding"),
    ("dairy", r"milk|cheese|yogurt|yoghurt|butter|margarine|becel|cream|eggs?\b|kefir"),
    ("meat", r"beef|chicken|turkey|pork|ham\b|bacon|sausage|salami|steak|patty|burger|lamb|veal|fish|"
             r"salmon|tuna|cod\b|tilapia|shrimp|crustacean|mollusk|tofu|frankfurter|hot dog|meat"),
    ("grains", r"oats?\b|oatmeal|rice|pasta|noodle|quinoa|cereal|granola|couscous|barley|macaroni|spaghetti"),
    ("produce", r"apple|banana|orange|berr(?:y|ies)|grape|melon|peach|pear|plum|mango|pineapple|kiwi|"
                r"lemon|lime|avocado|tomato|potato|carrot|broccoli|spinach|lettuce|kale|onion|garlic|"
                r"pepper|mushroom|cucumber|celery|corn|cabbage|squash|zucchini|asparagus|"
                r"cauliflower|peas|beans|fruit|vegetable|raw"),
]]

# Eaten out: worth logging, but nobody stocks a kitchen with it.
_EATEN_OUT = re.compile(
    r"pizza hut|mcdonald|tim hortons|wendy's|burger king|\bkfc\b|subway|taco bell|donair|"
    r"\bDQ\b|a&w|starbucks|domino|restaurant|fast food", re.I)

_COUNTER = re.compile(
    r"banana|apple(?!s? sauce)|orange|peach|pear|mango|avocado|tomato|onion|garlic|potato|"
    r"pineapple|watermelon|kiwi|lemon|lime|grapefruit", re.I)
_FRIDGE_ANYWAY = re.compile(
    r"mayo|ketchup|catsup|mustard|dressing|hummus|jam\b|salsa|juice|almond milk|whipped|pickle", re.I)


def aisle_for(food: dict) -> str:
    """Which aisle a food belongs in. Falls back to the homemade shelf, which is
    where dishes USDA describes in a sentence end up."""
    stocked = _stocked(food)
    if stocked:
        return stocked[0]
    if food.get("source") == "recipe":
        return "homemade"
    if food.get("source") == "off":
        return "protein"  # the Open Food Facts import is all protein bars
    name = food["name"]
    for aisle, pattern in _RULES:
        if pattern.search(name):
            return aisle
    return "homemade"


def place_for(food: dict, aisle: str) -> str:
    """Where a food lives at home: fridge | freezer | pantry | counter."""
    name = food["name"]
    if aisle == "frozen" or re.search(r"\bfrozen\b", name, re.I):
        return "freezer"
    if aisle == "produce":
        return "counter" if _COUNTER.search(name) else "fridge"
    if aisle == "bakery":
        return "counter"
    if aisle in ("dairy", "meat", "homemade") or _FRIDGE_ANYWAY.search(name):
        return "fridge"
    return "pantry"


def _stocked(food: dict):
    if food.get("source") != "fdc_sr_legacy" or not food.get("source_id"):
        return None
    return _STOCK.get(str(food["source_id"]))


def _tidy(name: str) -> str:
    """Imported names arrive with HTML entities and in capitals."""
    name = re.sub(r"\s+", " ", html.unescape(name)).strip()
    return name.capitalize() if name.isupper() or name.islower() else name


def _shelve(con: sqlite3.Connection, food: dict, last=None, times: int = 0) -> dict:
    """A food as it appears on a shelf: shopper name, aisle, place, and the
    amount its tag describes (the last amount logged, else an everyday one)."""
    stocked = _stocked(food)
    aisle = aisle_for(food)
    portions = food.pop("portions", None) or resolve.get_portions(con, food["id"])
    hint = stocked[2] if stocked else None
    if last is None and hint:
        # A one-portion view of the food makes _usual pick the hinted portion.
        wanted = [p for p in portions if hint in p["label"]][:1]
        usual = kitchen._usual({**food, "portions": wanted or portions}, None)
    else:
        usual = kitchen._usual({**food, "portions": portions}, last)
    label = stocked[1] if stocked else _tidy(food["name"])
    return {**food, "label": label, "aisle": aisle, "place": place_for({**food, "name": label}, aisle),
            "usual": usual, "times": times}


def _foods(con: sqlite3.Connection, where: str, args=()) -> list[dict]:
    return [dict(r) for r in con.execute(
        f"""SELECT f.id, f.name, f.brand, f.store, f.source, f.source_id, f.verified, f.in_kitchen,
                   n.kcal, n.protein_g, n.carb_g, n.fat_g, n.fiber_g
            FROM foods f JOIN food_nutrients n ON n.food_id = f.id
            LEFT JOIN recipes r ON r.food_id = f.id
            WHERE n.kcal IS NOT NULL AND COALESCE(r.archived, 0) = 0 AND ({where})""", args)]


def _logged(con: sqlite3.Connection) -> dict[int, tuple[int, sqlite3.Row]]:
    """food_id -> (times ever logged, the latest log row)."""
    return {r["food_id"]: (r["times"], r) for r in con.execute(
        """SELECT food_id, COUNT(*) AS times, MAX(id), qty_desc, grams FROM log
           WHERE food_id IS NOT NULL GROUP BY food_id""")}


def _browsable_bar(food: dict) -> bool:
    name = food["name"]
    return (food["brand"] or "").lower() in _BAR_BRANDS and name.isascii() and len(name) <= 60


def _shelf_name(food: dict) -> tuple[str, str]:
    words = re.findall(r"[a-z0-9]+", _tidy(food["name"]).lower())
    brand = (food["brand"] or "").lower()
    skip = {"protein", "bar", "bars", "high", "flavour", "flavor", "flavored", "flavoured", "low", "sugar",
            "and", *re.findall(r"[a-z0-9]+", brand)}
    return brand, " ".join(sorted(set(words) - skip))


def shop(con: sqlite3.Connection) -> dict:
    """The whole store. 'regulars' are foods Ryan has logged, most-logged first,
    whichever aisle they belong to; 'aisles' are the shelves in walking order.
    Portions are left out to keep this small; fetch a food by id for those."""
    logged = _logged(con)
    ids = ",".join("?" * len(_STOCK))
    stock = _foods(con, f"f.source = 'fdc_sr_legacy' AND f.source_id IN ({ids})", tuple(_STOCK))
    stock.sort(key=lambda f: _STOCK[str(f["source_id"])][3])
    own = _foods(con, "f.source IN ('manual', 'recipe') OR f.in_kitchen = 1 "
                      "OR f.id IN (SELECT food_id FROM log WHERE food_id IS NOT NULL)")
    own.sort(key=lambda f: (-logged.get(f["id"], (0,))[0], f["name"].lower()))
    bars = _foods(con, "f.source = 'off'")
    bars.sort(key=lambda f: ((f["brand"] or "").lower(), f["name"].lower()))

    shelves: dict[str, list[dict]] = {aisle: [] for aisle, _ in AISLES}
    regulars, seen, seen_bars = [], set(), set()
    # USDA rows Ryan happened to log carry their catalogue names, so on the aisles
    # they stand behind the products and staples.
    own.sort(key=lambda f: f["source"].startswith("fdc") and not _stocked(f))
    front = [f for f in own if not f["source"].startswith("fdc") or _stocked(f)]
    for food in [*front, *stock, *own[len(front):], *bars]:
        if food["id"] in seen:
            continue
        if _EATEN_OUT.search(food["name"]) and not food["in_kitchen"]:
            continue
        mine = food["id"] in logged or food["in_kitchen"]
        if food["source"] == "off":
            key = _shelf_name(food)
            if not mine and (not _browsable_bar(food) or not key[1] or key in seen_bars):
                continue
            seen_bars.add(key)
        seen.add(food["id"])
        times, last = logged.get(food["id"], (0, None))
        item = _shelve(con, food, last, times)
        shelves[item["aisle"]].append(item)
        if times:
            regulars.append(item)
    regulars.sort(key=lambda f: -f["times"])
    return {"regulars": regulars,
            "aisles": [{"id": aisle, "label": label, "foods": shelves[aisle]}
                       for aisle, label in AISLES if shelves[aisle]],
            "searchable": con.execute("SELECT COUNT(*) FROM foods").fetchone()[0]}


def shelf_food(con: sqlite3.Connection, food_id: int) -> dict | None:
    """One food as it stands on a shelf."""
    foods = _foods(con, "f.id = ?", (int(food_id),))
    if not foods:
        return None
    times, last = _logged(con).get(foods[0]["id"], (0, None))
    return _shelve(con, foods[0], last, times)


def search(con: sqlite3.Connection, query: str, limit: int = 24) -> list[dict]:
    """Search every food, shelved. Staples whose shopper name matches come
    first: 'ground beef' should not open on a USDA cooking variant."""
    words = re.findall(r"[a-z0-9%]+", query.lower())
    if not words:
        return []
    names = {sid: label.lower() for sid, (_, label, _, _) in _STOCK.items()}
    hits = [sid for sid, label in names.items()
            if all(re.search(rf"\b{re.escape(w)}", label) for w in words)]
    staples = _foods(con, f"f.source = 'fdc_sr_legacy' AND f.source_id IN ({','.join('?' * len(hits))})",
                     tuple(hits)) if hits else []
    staples.sort(key=lambda f: _STOCK[str(f["source_id"])][3])
    found = resolve.search(con, query, limit)
    have = {r["id"]: r["source_id"] for r in con.execute(
        f"SELECT id, source_id FROM foods WHERE id IN ({','.join('?' * len(found))})",
        tuple(f["id"] for f in found))}
    logged = _logged(con)
    # What Ryan actually eats, then staples, then the rest in relevance order.
    ranked = sorted([*staples, *({**f, "source_id": have[f["id"]]} for f in found)],
                    key=lambda f: 0 if f["id"] in logged or f["in_kitchen"] else 1 if _stocked(f) else 2)
    out, seen = [], set()
    for food in ranked:
        if food["id"] in seen or food.get("kcal") is None:
            continue
        seen.add(food["id"])
        times, last = logged.get(food["id"], (0, None))
        out.append(_shelve(con, food, last, times))
    return out[:limit]


def stocked_kitchen(con: sqlite3.Connection, date: str | None = None) -> list[dict]:
    """My Kitchen as shelves: kitchen_list's foods and order, each with the
    shelf fields, plus how many times it was logged in the last 60 days."""
    logged = _logged(con)
    since = kitchen._window_start(tracker._valid_date(date) if date else _dt.date.today().isoformat())
    recent = {r["food_id"]: r["n"] for r in con.execute(
        "SELECT food_id, COUNT(*) AS n FROM log WHERE date >= ? GROUP BY food_id", (since,))}
    foods = [_shelve(con, f, logged.get(f["id"], (0, None))[1], recent.get(f["id"], 0))
             for f in _foods(con, "f.in_kitchen = 1")]
    foods.sort(key=lambda f: (-f["times"], f["label"].lower()))
    return foods
