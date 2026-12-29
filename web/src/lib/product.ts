/**
 * What a food looks like on a shelf: a shape, two colours, and the few words
 * printed on its label. Worked out from the name, so any food in the database
 * can stand on a shelf without artwork of its own.
 */

import type { ShelfFood } from "@/types"

export type Shape =
  // produce
  | "round" | "banana" | "pear" | "avocado" | "berries" | "strawberry" | "grapes" | "cherries"
  | "pineapple" | "watermelon" | "melon" | "citrus" | "tree" | "carrot" | "leafy" | "pepper" | "long"
  | "potato" | "mushroom" | "stalks" | "corn" | "garlic" | "cabbage"
  // packages
  | "carton" | "eggs" | "tub" | "wedge" | "block" | "tray" | "loaf" | "bun" | "bagel" | "stack" | "box"
  | "can" | "soda" | "jar" | "bottle" | "squeeze" | "bag" | "bar" | "canister" | "mug" | "pizza"
  | "muffin" | "bowl" | "cookie" | "waffle"

export type Look = { shape: Shape; a: string; b: string; words: string[] }

type Rule = [RegExp, Shape, string, string]

// a = the main colour, b = the accent (label, stem, contents). First match wins.
const PRODUCE: Rule[] = [
  [/banana/, "banana", "#f2c832", "#8a6a1c"],
  [/strawberr/, "strawberry", "#d8343c", "#4c8f3a"],
  [/blueberr/, "berries", "#4a5fa8", "#33437e"],
  [/raspberr/, "berries", "#cf3b5e", "#a42746"],
  [/blackberr|berr/, "berries", "#5b3a72", "#402653"],
  [/grapefruit/, "citrus", "#ef8a62", "#e8604f"],
  [/grape/, "grapes", "#7a4a8c", "#5b8a3c"],
  [/cherr/, "cherries", "#b3243a", "#4c8f3a"],
  [/pineapple/, "pineapple", "#e2a72e", "#4c8f3a"],
  [/watermelon/, "watermelon", "#e6525a", "#3f8a4a"],
  [/cantaloupe|melon/, "melon", "#f0a35c", "#cdb98a"],
  [/orange|clementine|mandarin/, "citrus", "#f08c2a", "#f6b04c"],
  [/lemon/, "citrus", "#f3cf37", "#f9e480"],
  [/lime/, "citrus", "#7fb83a", "#bfdc7c"],
  [/kiwi/, "citrus", "#8a6b42", "#93bf4c"],
  [/avocado/, "avocado", "#4b6b33", "#d3dc86"],
  [/pear/, "pear", "#bccb4e", "#7a5a30"],
  [/peach|nectarine|apricot/, "round", "#f3a467", "#e4714f"],
  [/mango/, "round", "#f2a93b", "#d9603f"],
  [/plum/, "round", "#6d3f74", "#8b5a92"],
  [/apple/, "round", "#cf3a3a", "#e56a56"],
  [/tomato/, "round", "#de4433", "#ec6a55"],
  [/onion|shallot/, "round", "#c98a4b", "#e0ab72"],
  [/garlic/, "garlic", "#efe9e2", "#cdbfc4"],
  [/sweet potato|yam/, "potato", "#c4683f", "#9e4c2b"],
  [/potato/, "potato", "#cda36a", "#a47d49"],
  [/broccoli/, "tree", "#3f8a45", "#8dbb62"],
  [/cauliflower/, "tree", "#f1eddf", "#a9c77d"],
  [/carrot/, "carrot", "#ee8130", "#4c9a45"],
  [/spinach|kale|lettuce|romaine|arugula|greens|chard|basil|herb/, "leafy", "#4f9a48", "#86c069"],
  [/red pepper/, "pepper", "#d63a33", "#4c8f3a"],
  [/pepper/, "pepper", "#4f9e42", "#35702f"],
  [/cucumber/, "long", "#3f7f42", "#5f9d58"],
  [/zucchini|squash/, "long", "#4c7a38", "#7da35a"],
  [/mushroom/, "mushroom", "#efe4d4", "#d0bda4"],
  [/asparagus|celery|green bean|snap/, "stalks", "#6fae4a", "#4b8a3a"],
  [/corn/, "corn", "#f3cb42", "#6ba548"],
  [/cabbage|sprout/, "cabbage", "#8dbf5e", "#b5d98a"],
  [/peas|vegetable|veg/, "leafy", "#5fa84c", "#93c973"],
]

const PACKAGED: Rule[] = [
  // homemade things name their ingredients, so they come before those do
  [/overnight oats|creami/, "jar", "#e6d4b8", "#7c5a3c"],
  [/coffee/, "mug", "#5a3a28", "#f1ede6"],
  [/sloppy joe|sandwich(?!.*bread)/, "bowl", "#5d8a78", "#b0522f"],
  [/(?<!english )muffin/, "muffin", "#d8a05a", "#7fa7c4"],
  // protein
  [/whey|isolate|protein powder|casein/, "canister", "#26303a", "#e9edf0"],
  [/fib(?:re|er)4|creatine/, "canister", "#f3f5f2", "#3b8a6a"],
  // breakfast and bakery
  [/bagel/, "bagel", "#cf8f4a", "#a9682d"],
  [/tortilla(?! chip)|pita|wrap|naan/, "stack", "#efd9ab", "#c89a58"],
  [/buns?\b|rolls?\b/, "bun", "#d9964a", "#f3d9a4"],
  [/breads?\b|loaf|toast/, "loaf", "#c9864a", "#f1d6a6"],
  [/waffle/, "waffle", "#e2a855", "#b97c30"],
  [/pancake/, "stack", "#e3b06a", "#b87a38"],
  // eggs and dairy
  [/egg white/, "carton", "#f4f1e6", "#e0a92e"],
  [/eggs?\b/, "eggs", "#8e9aa0", "#e8c9a4"],
  [/cottage/, "tub", "#f4f7f8", "#3d8f7a"],
  [/yogurt(?!.*bar)|yoghurt|sour cream|kefir/, "tub", "#f4f7f8", "#3e6fae"],
  [/almond milk/, "carton", "#e9dcc7", "#8a5e3a"],
  [/skim milk|nonfat/, "carton", "#f4f7f8", "#4b9bc4"],
  [/\b1% milk|milk.*1%/, "carton", "#f4f7f8", "#2f7fc0"],
  [/\b2% milk|milk.*2%/, "carton", "#f4f7f8", "#2b5aa8"],
  [/\bmilk(?! chocolate)/, "carton", "#f4f7f8", "#c5383d"],
  [/half and half|whipped cream|creamer/, "carton", "#f7f1e2", "#b9853e"],
  [/ice cream/, "tub", "#f6ead0", "#8a5a3c"],
  [/hummus/, "tub", "#e9d3a2", "#a8652c"],
  [/margarine|becel/, "tub", "#f5d64c", "#2f62ab"],
  [/cream cheese/, "block", "#eef3f6", "#3f6fb0"],
  [/singles|cheese.*slice/, "block", "#f3a83a", "#2b4f9c"],
  [/parmesan/, "canister", "#3f8a4e", "#f5e6b0"],
  [/mozzarella|feta|swiss/, "wedge", "#f6eccb", "#e0cf9a"],
  [/cheddar|cheese(?! pizza|cake)/, "wedge", "#f0a336", "#d98420"],
  [/peanut butter|pbfit|pb&me|nut butter|almond butter/, "jar", "#b9783a", "#d4452f"],
  [/butter\b(?! chip| choc)/, "block", "#f7dc7a", "#c0902a"],
  [/tofu/, "block", "#eef0e4", "#5f9a57"],
  // meals
  [/pizza/, "pizza", "#e5b04e", "#cc4632"],
  [/tomato soup/, "can", "#c93a2e", "#f3e6cf"],
  // meat and fish: a tray, with the cut's own colour under the film
  [/salmon/, "tray", "#f08e68", "#f8c3a6"],
  [/tuna/, "can", "#2f6ea5", "#e9eef2"],
  [/cod|tilapia|fish|haddock/, "tray", "#f1e9e2", "#d9ccc4"],
  [/shrimp|prawn/, "tray", "#f4a88c", "#f9cfbd"],
  [/bacon/, "tray", "#c9473f", "#f3c9b8"],
  [/broth|soup/, "can", "#d8a13a", "#f7efdc"],
  [/chicken|turkey/, "tray", "#f2bfa8", "#f9dccd"],
  [/ground|patty|burger/, "tray", "#c4433f", "#dd6d62"],
  [/ham|salami|hot dog|sausage/, "tray", "#dc7f7a", "#efb0a8"],
  [/steak|beef(?! jerky)|sirloin/, "tray", "#b2333a", "#eec3b8"],
  [/pork/, "tray", "#e79a92", "#f7d5cc"],
  // drinks
  [/green tea/, "mug", "#a9bf5a", "#f1ede6"],
  [/tea\b/, "mug", "#a7592c", "#f1ede6"],
  [/orange juice/, "carton", "#f39a2c", "#4c9a45"],
  [/apple juice/, "carton", "#d9a53a", "#c43e35"],
  [/juice/, "carton", "#eeb93a", "#3f8a4a"],
  [/\bcola|\bsoda|energy drink/, "soda", "#c42b32", "#f7f4f0"],
  // cans, jars and bottles
  [/diced tomato|tomato sauce/, "can", "#c93a2e", "#f3e6cf"],
  [/lentil/, "bag", "#a8683c", "#f1e3c9"],
  [/black bean/, "can", "#3a3340", "#ecdfc6"],
  [/kidney/, "can", "#8a2f35", "#f1e2cf"],
  [/chickpea|beans?\b/, "can", "#d7b06a", "#5b4a2c"],
  [/canned corn/, "can", "#efc43c", "#3f8a4a"],
  [/pickle/, "jar", "#8fae4a", "#3f7a3c"],
  [/black olive/, "jar", "#3b3340", "#c9a24a"],
  [/olives/, "jar", "#8a9a42", "#c9563a"],
  [/jam|jelly/, "jar", "#c02f47", "#f4e6da"],
  [/salsa/, "jar", "#cf4530", "#5a9a48"],
  [/honey/, "jar", "#e6a32a", "#7a4a18"],
  [/coconut oil/, "jar", "#eef1ee", "#4f8f6a"],
  [/olive oil/, "bottle", "#8f9a34", "#f3ecd0"],
  [/oil\b/, "bottle", "#ecc84a", "#4f8a45"],
  [/maple syrup/, "bottle", "#9a4e22", "#f3e3c8"],
  [/soy sauce/, "bottle", "#33211f", "#c8382f"],
  [/hot sauce/, "bottle", "#cf3527", "#f4e7c8"],
  [/italian/, "bottle", "#cfb457", "#4c8a43"],
  [/mustard/, "squeeze", "#f0c02e", "#a8372a"],
  [/ketchup|catsup/, "squeeze", "#c92f29", "#f5efe4"],
  [/bbq|barbecue/, "squeeze", "#6a2a20", "#e59a35"],
  [/mayo|dressing|ranch/, "squeeze", "#f4f0e2", "#3a68a8"],
  [/flour/, "bag", "#f3ede0", "#b5483a"],
  [/sugar|splenda|sweetener/, "bag", "#f5c84a", "#3f6fae"],
  // cereal and grains
  [/cheerios/, "box", "#f3c52f", "#2f2a22"],
  [/corn flakes/, "box", "#f5f1e4", "#3e8f4c"],
  [/granola bar|cereal bar|protein bar|nutri|fibre one|fiber one/, "bar", "#c98a3e", "#fbf1dc"],
  [/oatmeal(?!.*(?:bar|cookie))/, "box", "#c0793a", "#f7ead0"],
  [/\boats?\b/, "canister", "#d9b98a", "#8a3a30"],
  [/brown rice|quinoa/, "bag", "#b98a55", "#f4e8d2"],
  [/rice cake/, "bag", "#eadfc4", "#5a8a5a"],
  [/rice/, "bag", "#f2efe6", "#3e7ab0"],
  [/pasta|spaghetti|macaroni|noodle/, "box", "#2f5fa5", "#f2cf62"],
  [/couscous/, "box", "#dca545", "#8a3c2e"],
  [/granola|cereal/, "bag", "#c08a4a", "#f7ecd6"],
  // snacks
  [/cookie(?!s? (?:&|and|dough|cream|n).*)|biscuit/, "cookie", "#d79a55", "#5a3622"],
  [/brownie/, "bar", "#5b3626", "#f0d9b8"],
  [/tortilla chip|tostitos/, "bag", "#e8b23c", "#3a5fa3"],
  [/chocolate chip/, "bag", "#5a3524", "#f4dfb4"],
  [/chip/, "bag", "#d23b33", "#f8d65a"],
  [/pretzel/, "bag", "#8a5230", "#f4e2c0"],
  [/popcorn/, "bag", "#f7ecc8", "#cf3a35"],
  [/cracker/, "box", "#d2503c", "#f6dfac"],
  [/jerky/, "bag", "#6b2f26", "#eac18e"],
  [/raisin|date|dried/, "bag", "#7a3f5a", "#f3dcc4"],
  [/chocolate|truffle|cand/, "bar", "#4a2a20", "#e3b661"],
  [/almond|cashew|walnut|pistachio|peanut|nuts?\b|seed/, "bag", "#c79a5e", "#5f3d22"],
  [/fries|wedge cut/, "bag", "#d9402f", "#f7d25a"],
]

// A wrapper takes its colours from the flavour, the way the aisle really looks.
const FLAVOURS: [RegExp, string, string][] = [
  [/birthday|sundae|sprinkle/, "#e88bb4", "#fff4d6"],
  [/oreo|cookies? (?:&|and|n) cream|cookies?.*cream/, "#2b3f73", "#eef3fb"],
  [/mint/, "#3f9c86", "#e6f6ef"],
  [/lemon/, "#f0cb3a", "#5b4a10"],
  [/blueberr/, "#4c68b3", "#eef1fb"],
  [/raspberr|strawberr|jelly|berry/, "#c93f63", "#fdeaf0"],
  [/coconut/, "#8cc6d6", "#23424c"],
  [/gingerbread|pumpkin|maple|cinnamon|apple/, "#c9702e", "#fff0dc"],
  [/caramel/, "#d08a2c", "#fff3da"],
  [/white choc/, "#efe2c6", "#6b4526"],
  [/peanut|reese|nut butter|almond|cashew|hazelnut|nut/, "#e07b26", "#fff1dc"],
  [/dough/, "#cfa468", "#4a2c1a"],
  [/s'?mores|marshmallow/, "#7d5a86", "#f8ecd9"],
  [/choc|brownie|fudge/, "#5a3426", "#f4dfc2"],
]
const WRAPPERS: [string, string][] = [
  ["#3b6f8f", "#eef5f8"], ["#7a4b7f", "#f7edf7"], ["#2f7f68", "#e9f6f0"], ["#b8483f", "#fdeeea"], ["#4b5563", "#f1f3f5"],
]

const FILLER = /\b(?:protein|bars?|high|low|sugar|flavou?r(?:ed)?|frozen|the|with|and|of|in|no|added|raw|grade a|large|dry|canned|prepared|regular|signature|kirkland|compliments|original|real|natural|soft|baked|100%|whole grain|carb killa)\b/gi

/** Up to three short words for the label. */
export type Lookable = Pick<ShelfFood, "name" | "label" | "brand" | "aisle">

function labelWords(food: Lookable): string[] {
  let text = food.label.replace(/\(.*?\)/g, " ")
  if (food.brand) text = text.replace(new RegExp(food.brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ")
  const pick = (s: string) => s.split(/[^\p{L}\p{N}%&'-]+/u).filter((w) => /[\p{L}\p{N}]/u.test(w))
  const lean = pick(text.replace(FILLER, " "))
  const words = lean.length > 0 ? lean : pick(food.brand ?? food.label)
  return words.slice(0, 3).map((w) => (w.length > 12 ? `${w.slice(0, 11)}.` : w))
    .map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w))
}

function hash(text: string) {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) | 0
  return Math.abs(h)
}

export function lookOf(food: Lookable): Look {
  const name = food.label.toLowerCase()
  const words = labelWords(food)
  const from = (rules: Rule[]) => rules.find(([pattern]) => pattern.test(name))
  const made = (rule: Rule): Look => ({ shape: rule[1], a: rule[2], b: rule[3], words })

  if (food.aisle === "produce") {
    const rule = from(PRODUCE)
    if (rule) return made(rule)
  }
  if (food.aisle === "protein" && !/whey|isolate|powder|casein|fib(?:re|er)4|creatine/.test(name)) {
    const flavour = FLAVOURS.find(([pattern]) => pattern.test(name))
    const [a, b] = flavour ? [flavour[1], flavour[2]] : WRAPPERS[hash(name) % WRAPPERS.length]
    return { shape: /cookie(?!s? (?:&|and|dough|cream))/.test(name) && !/bar/.test(name) ? "cookie" : "bar", a, b, words }
  }
  if (food.aisle === "frozen" && !/ice cream|waffle|pancake|pizza|burger|patty/.test(name)) {
    // Bagged, in the colour of what's inside.
    const inside = from(PRODUCE)
    if (inside && !/fries|french fried/.test(name)) return { shape: "bag", a: inside[2], b: "#f3f8fb", words }
  }
  const rule = from(PACKAGED)
  if (rule) return made(rule)
  if (food.aisle === "homemade") return { shape: "bowl", a: "#5d8a78", b: "#e0a95a", words }
  const [a, b] = WRAPPERS[hash(name) % WRAPPERS.length]
  return { shape: food.aisle === "frozen" || food.aisle === "snacks" ? "bag" : "box", a, b, words }
}
