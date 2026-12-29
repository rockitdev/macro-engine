"""Turn a product web page into a food to review.

A page arrives one of two ways: collected in the user's own browser (the
"Add to Kitchen" Shortcut, scripts/collect_page.js), or fetched here from a
pasted link. Many shops refuse the second, which is why the first exists.

Numbers come from, in order: a complete label on the page (structured data,
then its text), else Open Food Facts by the page's barcode, else whatever part
of the label was found. Nothing is invented: absent values are listed in
'missing', and nothing is saved until the user has reviewed the draft.
"""

import html as _html
import http.client
import ipaddress
import json
import re
import secrets
import socket
import sqlite3
import threading
import time
from html.parser import HTMLParser
from urllib.parse import parse_qsl, quote, urlencode, urljoin, urlsplit

from . import barcode as _barcode
from . import kitchen, resolve, store, tracker

MAX_PAGE = 3_000_000
_TIMEOUT = 10
MACROS = ("kcal", "protein_g", "carb_g", "fat_g")

_STORES = {
    "sobeys": "Sobeys", "safeway": "Safeway", "voila": "Voilà", "walmart": "Walmart", "costco": "Costco",
    "loblaws": "Loblaws", "realcanadiansuperstore": "Real Canadian Superstore", "nofrills": "No Frills",
    "atlanticsuperstore": "Atlantic Superstore", "metro": "Metro", "iga": "IGA", "foodland": "Foodland",
    "freshco": "FreshCo", "saveonfoods": "Save-On-Foods", "instacart": "Instacart", "target": "Target",
    "kroger": "Kroger", "wholefoodsmarket": "Whole Foods", "traderjoes": "Trader Joe's", "amazon": "Amazon",
    "well": "Well.ca", "bulkbarn": "Bulk Barn",
}


# ── Reading a page ───────────────────────────────────────────────────────────

class _Page(HTMLParser):
    """The same fields collect_page.js gathers, from raw HTML."""

    SKIP = {"script", "style", "noscript", "template", "svg"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.text, self.ld, self.meta = [], [], {}
        self.title = self.h1 = ""
        self._skip, self._into = 0, None

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "meta" and a.get("content"):
            key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            if re.search(r"title|site_name|brand|gtin|upc|ean", key):
                self.meta[key] = a["content"][:300]
        if tag == "script" and a.get("type", "").lower() == "application/ld+json":
            self._into = "ld"
            self.ld.append("")
        elif tag == "title" and not self.title and not self._skip:
            self._into = "title"
        elif tag == "h1" and not self.h1:
            self._into = "h1"
        if tag in self.SKIP:
            self._skip += 1

    def handle_endtag(self, tag):
        if tag in self.SKIP and self._skip:
            self._skip -= 1
        if tag in ("script", "title", "h1"):
            self._into = None

    def handle_data(self, data):
        if self._into == "ld":
            self.ld[-1] += data
            return
        clean = re.sub(r"\s+", " ", data).strip()
        if self._skip or not clean:
            return
        if self._into == "title":
            self.title = f"{self.title} {clean}".strip()
            return
        if self._into == "h1":
            self.h1 = f"{self.h1} {clean}".strip()
        self.text.append(clean)


def page_from_html(url: str, source: str) -> dict:
    p = _Page()
    p.feed(source)
    return {"url": url, "title": p.title, "h1": p.h1, "meta": p.meta, "ld": p.ld, "text": "\n".join(p.text)}


def page_from_payload(payload) -> dict:
    """Check what a browser sent. It may be a JSON string: a Shortcut can only
    put text in a request field."""
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except json.JSONDecodeError:
            raise ValueError("The page didn't come through. Share it from Safari, with the product page open.")
    if not isinstance(payload, dict):
        raise ValueError("page must be an object")
    url = payload.get("url")
    if not isinstance(url, str) or urlsplit(url).scheme not in ("http", "https"):
        raise ValueError("page.url must be a web address")
    meta = payload.get("meta") if isinstance(payload.get("meta"), dict) else {}
    ld = payload.get("ld") if isinstance(payload.get("ld"), list) else []

    def words(key):
        return payload[key] if isinstance(payload.get(key), str) else ""
    return {"url": url[:2000], "title": words("title")[:300], "h1": words("h1")[:300], "text": words("text"),
            "meta": {str(k): v for k, v in meta.items() if isinstance(v, str)},
            "ld": [s for s in ld if isinstance(s, str)]}


# ── Fetching a pasted link ───────────────────────────────────────────────────

def _address(host: str, port: int) -> str:
    """One public address for a host. This server can see a private network, so
    a link may not point into it; connecting to the address checked here (not
    looking the name up again) keeps the answer from changing in between."""
    try:
        found = [info[4][0] for info in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)]
    except (OSError, UnicodeError):
        raise ValueError(f"Could not find {host}. Check the link.")
    if not found or not all(ipaddress.ip_address(a.split("%")[0]).is_global for a in found):
        raise ValueError("That link points inside a private network.")
    return next((a for a in found if ":" not in a), found[0])


class _HTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.create_connection((_address(self.host, self.port), self.port), self.timeout)


class _HTTPS(http.client.HTTPSConnection):
    def connect(self):
        raw = socket.create_connection((_address(self.host, self.port), self.port), self.timeout)
        self.sock = self._context.wrap_socket(raw, server_hostname=self.host)


def _get(url: str) -> tuple[int, str, str, bytes]:
    """(status, content type, final url, body), following a few redirects."""
    for _ in range(6):
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise ValueError("That isn't a web link.")
        con = (_HTTPS if parts.scheme == "https" else _HTTP)(
            parts.hostname, parts.port or (443 if parts.scheme == "https" else 80), timeout=_TIMEOUT)
        try:
            con.request("GET", quote(parts.path or "/", safe="/%:@!$&'()*+,;=~-._")
                        + (f"?{parts.query}" if parts.query else ""),
                        headers={"User-Agent": "Mozilla/5.0 (compatible; macro-engine/1)",
                                 "Accept": "text/html", "Accept-Language": "en"})
            resp = con.getresponse()
            where = resp.getheader("Location")
            if resp.status in (301, 302, 303, 307, 308) and where:
                url = urljoin(url, where)
                continue
            return resp.status, resp.getheader("Content-Type") or "text/html", url, resp.read(MAX_PAGE)
        finally:
            con.close()
    raise ValueError("That link keeps redirecting.")


def fetch(url: str) -> dict:
    """Fetch a pasted link. Raises ValueError with something the user can act on."""
    url = url.strip()
    if "://" not in url:
        url = "https://" + url
    try:
        host = urlsplit(url).hostname
        urlsplit(url).port
    except ValueError:
        raise ValueError("That isn't a web link.")
    refused = (f"{host} doesn't let apps read its pages. Open it in Safari and share it to Add to Kitchen, "
               "or add the food by hand.")
    try:
        status, kind, final, raw = _get(url)
    except (OSError, http.client.HTTPException):
        raise ValueError(refused)
    if status in (404, 410):
        raise ValueError("That page doesn't exist. Check the link.")
    if status != 200:
        raise ValueError(refused)
    if "html" not in kind.lower():
        raise ValueError("That link isn't a web page.")
    charset = re.search(r"charset=[\"']?([\w-]+)", kind, re.I)
    try:
        source = raw.decode(charset[1] if charset else "utf-8", "replace")
    except LookupError:
        source = raw.decode("utf-8", "replace")
    page = page_from_html(final, source)
    if re.search(r"access denied|just a moment|are you (?:a )?(?:human|robot)|captcha", page["title"], re.I):
        raise ValueError(refused)
    return page


# ── Structured data ──────────────────────────────────────────────────────────

def _nodes(value):
    if isinstance(value, dict):
        yield value
        for v in value.values():
            yield from _nodes(v)
    elif isinstance(value, list):
        for v in value:
            yield from _nodes(v)


def _is(node: dict, kind: str) -> bool:
    types = node.get("@type")
    return kind in (types if isinstance(types, list) else [types])


def _str(value) -> str:
    if isinstance(value, list):
        value = value[0] if value else None
    if isinstance(value, dict):
        value = value.get("name")
    if value is None or isinstance(value, (dict, list)):
        return ""
    return re.sub(r"\s+", " ", _html.unescape(str(value))).strip()


def _word_set(text: str) -> set[str]:
    return set(re.findall(r"\w+", text.lower()))


def _product(page: dict) -> dict:
    """The page's own product. Shops also list related products, so the one
    named most like the page's heading wins."""
    products = []
    for block in page["ld"]:
        try:
            products += [n for n in _nodes(json.loads(block, strict=False)) if _is(n, "Product")]
        except (json.JSONDecodeError, RecursionError):
            continue
    heading = _word_set(f"{page['h1']} {page['title']}")

    def match(node):
        words = _word_set(_str(node.get("name")))
        return len(words & heading) / len(words) if words else 0
    return max(products, key=match, default={})


def _gtin(value) -> str | None:
    """A barcode as printed on one package, or None. GTIN-14s that start with
    1-9 number a case of the product, not the product."""
    digits = re.sub(r"\D", "", str(value))
    if len(digits) == 14 and digits[0] == "0":
        digits = digits[1:]
    if len(digits) == 13 and digits[0] == "0":
        digits = digits[1:]
    if len(digits) not in (8, 12, 13):
        return None
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(reversed(digits)))
    return digits if total % 10 == 0 else None


def _find_barcode(product: dict, page: dict) -> str | None:
    values = [v for n in _nodes(product) for k, v in n.items() if re.match(r"gtin|upc|ean|barcode", k, re.I)]
    values += [v for k, v in page["meta"].items() if re.search(r"gtin|upc|\bean", k)]
    return next((g for g in map(_gtin, values) if g), None)


# ── The nutrition label ──────────────────────────────────────────────────────

_NUM = r"(?:<\s*)?\d+(?:[.,]\d+)*"
_LABELS = {
    "kcal": r"calories(?!\s+from)|energy|énergie",
    "fat_g": r"(?<!saturated )(?<!trans )(?:total )?\bfat\b|\blipides\b",
    "carb_g": r"(?:total )?carbohydrates?\b|\bcarbs\b|\bglucides\b",
    "fiber_g": r"(?:dietary )?fib(?:re|er)s?\b",
    "protein_g": r"\bproteins?\b|\bprotéines\b",
}
_OTHER = re.compile(r"satur|trans\b|sugar|sucre|polyol|cholest|sodium|salt|calcium|potassium|iron", re.I)
_VALUE = re.compile(rf"[\s:|/(),~≈-]{{0,6}}({_NUM})\s*(kcal|cal(?:ories)?\b|kj|mg|g\b|%)?", re.I)
_SERVING = re.compile(
    rf"(?:serving\s+size|portion|per|pour|for)\b\s*:?\s*(?P<label>[^()]{{0,40}}?)\s*\(?\s*(?P<amount>{_NUM})\s*(?:g|ml)\b",
    re.I)
_COLUMN = re.compile(rf"(?<![\d.,])({_NUM})\s*(?:g|ml)\b", re.I)


def _number(text: str) -> float:
    text = re.sub(r"[<\s]", "", text)
    if re.fullmatch(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?", text):
        return float(text.replace(",", ""))
    text = text.replace(",", ".")
    whole, _, rest = text.partition(".")
    return float(f"{whole}.{rest.replace('.', '') or 0}")


def _values_after(text: str) -> list[tuple[float, str]]:
    """The run of numbers right after a label: one per column."""
    start = re.match(r"[^\d<]{0,30}", text).end()
    gap = text[:start].lower()
    if _OTHER.search(gap) or any(re.search(p, gap, re.I) for p in _LABELS.values()):
        return []
    out, at = [], start
    while len(out) < 8:
        m = _VALUE.match(text, at)
        if not m:
            break
        out.append((_number(m[1]), (m[2] or ("kj" if "kj" in gap else "")).lower()))
        at = m.end()
    return out


def _pick(key: str, values: list[tuple[float, str]]) -> float | None:
    if key != "kcal":
        return next((v for v, unit in values if unit == "g"), None)
    plain = next((v for v, unit in values if unit == "" or unit.startswith(("kcal", "cal"))), None)
    if plain is not None:
        return plain
    kj = next((v for v, unit in values if unit == "kj"), None)
    return round(kj / 4.184) if kj is not None else None


def _adds_up(f: dict) -> bool | None:
    """Do the macros account for the calories? None when some are absent."""
    if any(f.get(k) is None for k in MACROS):
        return None
    made = 4 * f["protein_g"] + 4 * f["carb_g"] + 9 * f["fat_g"]
    return abs(made - f["kcal"]) <= max(25, 0.3 * f["kcal"])


def _basis(head: str) -> dict:
    """What the first column of numbers is for: a serving or 100 g."""
    out = {"basis": None, "portion_label": None, "portion_grams": None}
    marks = []
    for m in _SERVING.finditer(head):
        label = re.sub(r"\s+", " ", m["label"]).strip(" :-–,/|")
        # "Per 1 bagel (90 g)" names a portion; "Portions Per ..." does not.
        label = re.sub(r"^(?:(?:serving\s*(?:size)?|portions?|size|per)\b\s*:?\s*)+", "", label, flags=re.I)
        marks.append((label.strip(), _number(m["amount"])))
    if not marks:
        # Bare column headings: "100g  60g"
        marks = [("", _number(m[1])) for m in list(_COLUMN.finditer(head))[-2:]]
    for label, grams in marks:
        hundred = grams == 100 and not label
        out["basis"] = out["basis"] or ("100g" if hundred else "portion")
        if not hundred and grams > 0 and out["portion_grams"] is None:
            out["portion_label"] = label or "1 serving"
            out["portion_grams"] = grams
    return out


def read_label(text: str) -> dict | None:
    """Find a nutrition label in a page's text. Each place that mentions
    calories is tried and the fullest one wins."""
    text = text.replace("\xa0", " ")
    best, best_score = None, (0, 0)
    for anchor in list(re.finditer(_LABELS["kcal"], text, re.I))[:60]:
        body = text[anchor.start():anchor.start() + 1200]
        around = text[max(0, anchor.start() - 200):anchor.start() + 600]
        after: dict = {}
        before: dict = {}
        for key, pattern in _LABELS.items():
            for m in re.finditer(pattern, body, re.I):
                values = _values_after(body[m.end():m.end() + 160])
                value = _pick(key, values)
                if value is not None:
                    after.setdefault(key, value)
                    # A kJ row stands in only until a kcal row turns up.
                    if key != "kcal" or any(unit != "kj" for _, unit in values):
                        after[key] = value
                        break
            unit = r"(?:kcal|cal)?" if key == "kcal" else "g"
            m = re.search(rf"({_NUM})\s*{unit}\s*(?:{pattern})", around, re.I)
            if m:
                before[key] = _number(m[1])
        # Labels read "Protein 18 g". Some read "18 g protein"; taking one for
        # the other shifts every number by a row, so the sums decide.
        found = before if _adds_up(after) is not True and _adds_up(before) else after
        score = (sum(k in found for k in MACROS), 1 if _adds_up(found) else 0)
        if score > best_score:
            best_score = score
            head = text[max(0, anchor.start() - 300):anchor.start()]
            best = {**{k: found.get(k) for k in _LABELS}, **_basis(head)}
    return best if best_score[0] >= 2 else None


def _label_from_data(product: dict) -> dict | None:
    nutrition = next((n for n in _nodes(product) if _is(n, "NutritionInformation")), None)
    if not nutrition:
        return None

    def grams(key):
        m = re.search(rf"({_NUM})\s*(mg|g)?", _str(nutrition.get(key)))
        return None if not m else round(_number(m[1]) / (1000 if m[2] == "mg" else 1), 3)
    energy = re.search(rf"({_NUM})\s*(kj)?", _str(nutrition.get("calories")), re.I)
    out = {
        "kcal": None if not energy else round(_number(energy[1]) / 4.184) if energy[2] else _number(energy[1]),
        "protein_g": grams("proteinContent"), "carb_g": grams("carbohydrateContent"),
        "fat_g": grams("fatContent"), "fiber_g": grams("fiberContent"),
    }
    if all(v is None for v in out.values()):
        return None
    size = _str(nutrition.get("servingSize"))
    return {**out, **_basis(f"serving size {size}" if size else "")}


# ── Drafts ───────────────────────────────────────────────────────────────────

_TRACKING = re.compile(r"^(?:utm_|gclid|fbclid|msclkid|srsltid|ref$|source$|_ga)", re.I)


def link_key(url: str) -> str:
    """The alias that remembers a page, so sharing it again finds the same food."""
    parts = urlsplit(url)
    query = urlencode(sorted((k, v) for k, v in parse_qsl(parts.query) if not _TRACKING.match(k)))
    host = (parts.hostname or "").removeprefix("www.")
    return f"link:{host}{parts.path.rstrip('/')}{'?' + query if query else ''}"


def _barcode_forms(code: str) -> list[str]:
    # Scanners report a 12-digit UPC with or without its leading zero.
    return [code, "0" + code] if len(code) == 12 else [code]


def _complete(label: dict | None) -> bool:
    return bool(label) and all(label.get(k) is not None for k in MACROS)


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[®™©]", "", text)).strip()[:120]


def _name(product: dict, page: dict) -> str:
    title = re.split(r"\s+[|–—]\s+|\s+-\s+", page["title"])[0]
    return next((n for n in map(_clean, (_str(product.get("name")), page["h1"],
                                         page["meta"].get("og:title", ""), title)) if n), "")


def _known(con: sqlite3.Connection, keys: list[str]) -> int | None:
    """The food these keys already belong to: imported, scanned, or loaded
    from Open Food Facts, which files foods under their barcode."""
    for key in keys:
        hit = resolve.lookup_alias(con, key)
        if hit:
            return hit[0]["id"]
        row = con.execute("SELECT id FROM foods WHERE source = 'off' AND source_id = ?", (key,)).fetchone()
        if row:
            return row["id"]
    return None


def _same_name(con: sqlite3.Connection, name: str, brand: str) -> int | None:
    """A food of the user's own with this name and brand, give or take
    punctuation. Only a suggestion: names can be shared, barcodes can't."""
    def plain(text):
        return " ".join(re.findall(r"\w+", re.sub(r"['’]", "", (text or "").lower())))
    if not name or not brand:
        return None
    wanted = plain(name).removeprefix(plain(brand)).strip()
    for row in con.execute("""SELECT f.id, f.name, f.brand FROM foods f LEFT JOIN recipes r ON r.food_id = f.id
                              WHERE f.source IN ('manual', 'off') AND f.brand IS NOT NULL AND r.food_id IS NULL
                              ORDER BY f.in_kitchen DESC, f.id"""):
        if plain(row["brand"]) == plain(brand) and plain(row["name"]).removeprefix(plain(brand)).strip() == wanted:
            return row["id"]
    return None


def draft(con: sqlite3.Connection, page: dict) -> dict:
    """Read a page into a food for review. 'existing' is this very product,
    saved before; 'similar' is a food that is probably it."""
    product = _product(page)
    host = (urlsplit(page["url"]).hostname or "").removeprefix("www.")
    code = _find_barcode(product, page)
    keys = [*(_barcode_forms(code) if code else []), link_key(page["url"])]
    name = _name(product, page)
    brand = _clean(_str(product.get("brand")) or page["meta"].get("product:brand", ""))

    label, source = _label_from_data(product), "page"
    if not _complete(label):
        read = read_label(page["text"])
        if read and (label is None or _complete(read)):
            label = read
    if not _complete(label) and code:
        try:
            found = _barcode.lookup(code)
        except Exception:
            found = None  # the page's own numbers still stand
        if _complete(found):
            label, source = {**found, "basis": "100g"}, "openfoodfacts"
            brand = brand or found["brand"] or ""

    out = {
        "url": page["url"], "site": host, "name": name, "brand": brand or None,
        "store": next((s for part in host.split(".") if (s := _STORES.get(part))), None),
        "barcode": code, "keys": keys, "source": source if label else None,
        **{k: (label or {}).get(k) for k in (*MACROS, "fiber_g", "basis", "portion_label", "portion_grams")},
    }
    out["missing"] = [k for k in MACROS if out[k] is None]
    if out["basis"] != "100g" and not out["portion_grams"]:
        out["missing"].append("portion_grams")
    out["adds_up"] = _adds_up(out)
    known = _known(con, keys)
    out["existing"] = store.shelf_food(con, known) if known else None
    similar = None if out["existing"] else _same_name(con, name, brand)
    out["similar"] = store.shelf_food(con, similar) if similar else None
    return out


def save(con: sqlite3.Connection, body: dict) -> dict:
    """Save a reviewed draft and put it in the kitchen. Sending the same one
    twice finds the food the first one made. With 'food_id' the page is
    remembered as that food instead, whose numbers stay as they are."""
    keys = body.get("keys")
    if not isinstance(keys, list) or not 1 <= len(keys) <= 4 or not all(isinstance(k, str) and k.strip() for k in keys):
        raise ValueError("keys must list the page's link or barcode")
    per_portion = body.get("macros_are_per_portion", False)
    if not isinstance(per_portion, bool):
        raise ValueError("macros_are_per_portion must be true or false")
    food_id = _known(con, keys)
    if food_id is None and body.get("food_id") is not None:
        food_id = body["food_id"]
        if isinstance(food_id, bool) or not isinstance(food_id, int):
            raise ValueError("food_id must be an integer")
        for key in keys:
            tracker.add_alias(con, key, food_id)
    if food_id is None:
        absent = [k for k in ("name", *MACROS) if body.get(k) is None]
        if absent:
            raise ValueError("missing " + ", ".join(absent))
        grams = body.get("portion_grams")
        food_id = tracker.add_food(
            con, body["name"], body["kcal"], body["protein_g"], body["carb_g"], body["fat_g"],
            body.get("fiber_g"), body.get("brand"), body.get("store"), body.get("portion_label"), grams,
            per_portion, keys[0])["food_id"]
        for key in keys[1:]:
            tracker.add_alias(con, key, food_id, grams if body.get("portion_label") else None)
    kitchen.set_kitchen(con, food_id, True)
    return store.shelf_food(con, food_id)


# A page shared from the phone waits here until its review screen opens. Losing
# one to a restart only means sharing again, so memory is enough.
_WAITING: dict[str, tuple[float, dict]] = {}
_LOCK = threading.Lock()
_KEEP_SECONDS, _KEEP_COUNT = 3600, 20


def hold(page: dict) -> str:
    key = secrets.token_urlsafe(12)
    now = time.time()
    with _LOCK:
        for old in [k for k, (at, _) in _WAITING.items() if now - at > _KEEP_SECONDS]:
            del _WAITING[old]
        while len(_WAITING) >= _KEEP_COUNT:
            del _WAITING[next(iter(_WAITING))]
        _WAITING[key] = (now, page)
    return key


def held(key: str) -> dict | None:
    with _LOCK:
        at, page = _WAITING.get(key, (0, None))
    return page if time.time() - at <= _KEEP_SECONDS else None
