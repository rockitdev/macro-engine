/**
 * KitchenView — your own little grocery store. Two rooms:
 *   My kitchen  everything you keep on hand, on the shelf where it lives
 *   The store   aisles to walk, and search over every food in the database
 *
 * Shelf tags carry calories and protein where a shop would print the price.
 * Tapping + sends the product to My kitchen; tapping the product picks it up.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"

import { ApiError, deleteLogs, getSharedPage, getShelves, getShop, readLink, searchShop, setKitchen } from "@/api"
import { BarcodeFlow } from "@/components/barcode-flow"
import { ImportSheet } from "@/components/import-sheet"
import { ProductArt } from "@/components/product-art"
import { ProductSheet } from "@/components/product-sheet"
import { BottomSheet, BottomSheetContent } from "@/components/ui/bottom-sheet"
import { formatGrams, formatKcal, isoToday } from "@/lib/format"
import { defaultMeal } from "@/lib/meals"
import type { ImportDraft, ShelfFood, Shop, Usual } from "@/types"

import "./kitchen.css"

type Room = "home" | "store"
type Sort = "usual" | "protein" | "kcal" | "name"

const PLACES = [
  { id: "fridge", label: "Fridge" },
  { id: "freezer", label: "Freezer" },
  { id: "counter", label: "Counter" },
  { id: "pantry", label: "Pantry" },
] as const

const SORTS: { id: Sort; label: string }[] = [
  { id: "usual", label: "Most logged" },
  { id: "protein", label: "Most protein per calorie" },
  { id: "kcal", label: "Fewest calories" },
  { id: "name", label: "A to Z" },
]

/** Products on an aisle's front shelf before "See all". */
const FRONT = 14
/** A pasted link rather than a food's name. */
const LINK = /^(https?:\/\/\S+|[\w-]+(\.[\w-]+)+\/\S+)$/i
/** Regulars offered at a time. */
const RESTOCK = 12

function sorted(foods: ShelfFood[], sort: Sort) {
  if (sort === "usual") return foods // the server's order: most logged first
  const density = (f: ShelfFood) => (f.kcal && f.protein_g != null ? f.protein_g / f.kcal : 0)
  return [...foods].sort((x, y) =>
    sort === "protein" ? density(y) - density(x)
    : sort === "kcal" ? x.usual.kcal - y.usual.kcal
    : x.label.localeCompare(y.label))
}

/** "1 x 1 medium (7" long)" reads as "1 medium" on a tag. */
function tagAmount({ item, grams }: Usual) {
  if (!("unit" in item)) return `${formatGrams(grams)} g`
  const unit = item.unit.replace(/^(\d+)\.0\b/, "$1").replace(/\s*\(.*$/, "").replace(/,.*$/, "").trim()
  if (item.qty === 1) return /^\d/.test(unit) ? unit : `1 ${unit}`
  return /^1 /.test(unit) ? `${formatGrams(item.qty)} ${unit.slice(2)}` : `${formatGrams(item.qty)} × ${unit}`
}

/** The name on a tag. A brand in front would push the food itself off the end,
 *  except on bars, where the brand is what tells them apart. */
function tagName(food: ShelfFood) {
  const brand = food.brand?.toLowerCase()
  if (!brand || food.aisle === "protein" || !food.label.toLowerCase().startsWith(`${brand} `)) return food.label
  const rest = food.label.slice(brand.length).trim()
  return rest[0].toUpperCase() + rest.slice(1)
}

/** Toss a copy of the product from the shelf to the My kitchen switch. */
function toss(art: Element | null | undefined, target: HTMLElement | null) {
  if (!art || !target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const from = art.getBoundingClientRect()
  const to = target.getBoundingClientRect()
  const copy = art.cloneNode(true) as SVGElement
  copy.style.cssText = `position:fixed;left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;z-index:60;pointer-events:none;margin:0`
  document.body.append(copy)
  const dx = to.left + to.width / 2 - (from.left + from.width / 2)
  const dy = to.top + to.height / 2 - (from.top + from.height / 2)
  const flight = copy.animate(
    [
      { transform: "none", opacity: 1, easing: "cubic-bezier(.2,.7,.4,1)" },
      { transform: `translate(${dx * 0.35}px, ${Math.min(dy * 0.45, 0) - 46}px) scale(1.12) rotate(-9deg)`, opacity: 1, offset: 0.4, easing: "cubic-bezier(.5,0,.8,.5)" },
      { transform: `translate(${dx}px, ${dy}px) scale(.16) rotate(14deg)`, opacity: 0.7 },
    ],
    { duration: 560 },
  )
  flight.onfinish = () => {
    copy.remove()
    target.animate([{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }], { duration: 220 })
  }
  flight.oncancel = () => copy.remove()
}

function Product({ food, atHome, fresh, onOpen, onToggle }: {
  food: ShelfFood
  atHome: boolean
  /** Position in the just-added batch, for the landing on the shelf. */
  fresh?: number
  onOpen: () => void
  /** Leave out where everything is already at home. */
  onToggle?: (art: Element | null | undefined) => void
}) {
  const cell = useRef<HTMLLIElement>(null)
  return (
    <li
      ref={cell}
      className="product"
      data-addable={onToggle ? true : undefined}
      data-fresh={fresh != null || undefined}
      style={fresh != null ? { "--i": Math.min(fresh, 10) } as CSSProperties : undefined}
    >
      <button type="button" className="product-main" onClick={onOpen}>
        <ProductArt food={food} />
        <span className="shelf-tag">
          <span className="shelf-tag-name">{tagName(food)}</span>
          <span className="shelf-tag-amount">{tagAmount(food.usual)}</span>
          <span className="shelf-tag-macros num">
            <span><strong>{formatKcal(food.usual.kcal)}</strong> kcal</span>
            <span className="shelf-tag-protein"><abbr title="Protein, grams">P</abbr> {formatKcal(food.usual.protein_g)}</span>
          </span>
        </span>
      </button>
      {onToggle && (
        <button
          type="button"
          className="stock-btn"
          aria-pressed={atHome}
          aria-label={atHome ? `Take ${food.label} out of your kitchen` : `Add ${food.label} to your kitchen`}
          onClick={() => onToggle(cell.current?.querySelector(".product-art"))}
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            {atHome ? <path d="m5 12.5 4.5 4.5L19 7.5"/> : <path d="M12 5v14M5 12h14"/>}
          </svg>
        </button>
      )}
    </li>
  )
}

export function KitchenView({ refreshKey, shared, onSharedOpened, onSay, onLogged, onAddFood }: {
  /** Changes when the kitchen may have changed elsewhere. */
  refreshKey: string
  /** A page the phone shared, to open for checking. */
  shared: string | null
  onSharedOpened: () => void
  onSay: (text: string, undo?: () => Promise<void>) => void
  onLogged: () => Promise<void>
  onAddFood: (name: string) => void
}) {
  const [room, setRoom] = useState<Room>("home")
  const [home, setHome] = useState<ShelfFood[] | null>(null)
  const [shop, setShop] = useState<Shop | null>(null)
  const [aisleId, setAisleId] = useState<string | null>(null)
  const [sort, setSort] = useState<Sort>("usual")
  const [query, setQuery] = useState("")
  const [found, setFound] = useState<{ term: string; foods: ShelfFood[] } | null>(null)
  const [picked, setPicked] = useState<ShelfFood | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Added since the kitchen was last looked at; these drop onto their shelf.
  const [fresh, setFresh] = useState<number[]>([])
  const [draft, setDraft] = useState<ImportDraft | null>(null)
  const [draftOpen, setDraftOpen] = useState(false)
  const [reading, setReading] = useState(false)
  // Apart from `error`, which a refresh of the shelves clears.
  const [pageError, setPageError] = useState<string | null>(null)
  const homeTab = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    try {
      const [shelves, store] = await Promise.all([getShelves(isoToday()), getShop()])
      setHome(shelves.foods)
      setShop(store)
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not open your kitchen")
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([getShelves(isoToday()), getShop()])
      .then(([shelves, store]) => {
        if (!active) return
        setHome(shelves.foods)
        setShop(store)
        setError(null)
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof ApiError ? err.message : "Could not open your kitchen")
      })
    return () => { active = false }
  }, [refreshKey])

  // The room switch sticks just under the app header, whatever height that is.
  useEffect(() => {
    const header = document.querySelector<HTMLElement>(".app-header")
    if (!header) return
    const observer = new ResizeObserver(() => root.current?.style.setProperty("--header-h", `${header.offsetHeight}px`))
    observer.observe(header)
    return () => observer.disconnect()
  }, [])

  const term = query.trim()
  useEffect(() => {
    if (term.length < 2 || LINK.test(term)) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchShop(term, controller.signal)
        .then(({ foods }) => { setFound({ term, foods }); setError(null) })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return
          setError(err instanceof ApiError ? err.message : "Search failed")
        })
    }, 180)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [term])

  const homeIds = useMemo(() => new Set(home?.map((f) => f.id)), [home])
  const restock = useMemo(
    () => (shop?.regulars ?? []).filter((f) => !homeIds.has(f.id)).slice(0, RESTOCK), [shop, homeIds])

  /** Put foods in the kitchen or take them out: shown at once, put back if saving fails. */
  const stock = useCallback(async (foods: ShelfFood[], on: boolean) => {
    const ids = foods.map((f) => f.id)
    const show = (list: ShelfFood[], present: boolean) =>
      setHome((now) => {
        const rest = (now ?? []).filter((f) => !list.some((g) => g.id === f.id))
        return present ? [...rest, ...list] : rest
      })
    show(foods, on)
    setFresh((now) => (on ? [...now.filter((id) => !ids.includes(id)), ...ids] : now.filter((id) => !ids.includes(id))))
    const results = await Promise.allSettled(ids.map((id) => setKitchen(id, on)))
    const failed = foods.filter((_, i) => results[i].status === "rejected")
    if (failed.length > 0) {
      show(failed, !on)
      setError(`Could not ${on ? "add" : "take out"} ${failed.length === 1 ? failed[0].label : `${failed.length} foods`}. Check the connection and try again.`)
    } else setError(null)
    return foods.filter((f) => !failed.includes(f))
  }, [])

  async function toggle(food: ShelfFood, art?: Element | null) {
    const on = !homeIds.has(food.id)
    if (on) toss(art, homeTab.current)
    const done = await stock([food], on)
    if (done.length === 0) return
    onSay(on ? `Added ${food.label} to your kitchen` : `Took ${food.label} out of your kitchen`,
      async () => { await stock([food], !on) })
  }

  async function addAll(foods: ShelfFood[]) {
    const done = await stock(foods, true)
    if (done.length > 0) onSay(`Added ${done.length} foods to your kitchen`, async () => { await stock(done, false) })
  }

  /** Open a page that has been read: to check it, or the food it already is. */
  const openDraft = useCallback((next: ImportDraft) => {
    setQuery("")
    setPageError(null)
    if (next.existing) {
      setPicked(next.existing)
      setSheetOpen(true)
      return
    }
    setDraft(next)
    setDraftOpen(true)
  }, [])

  useEffect(() => {
    if (!shared) return
    getSharedPage(shared)
      .then(openDraft)
      .catch((err: unknown) => setPageError(err instanceof ApiError ? err.message : "Could not open that page"))
      .finally(onSharedOpened)
    // Once per shared page; the callbacks are not part of what was shared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared])

  async function read() {
    setReading(true)
    setPageError(null)
    try {
      openDraft(await readLink(term))
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "Could not read that page")
    } finally {
      setReading(false)
    }
  }

  function enter(next: Room, aisle: string | null = null) {
    if (room === "home" && next === "store") setFresh([])
    setRoom(next)
    setAisleId(aisle)
    setQuery("")
    window.scrollTo({ top: 0 })
  }

  const product = (food: ShelfFood, buttons = true) => (
    <Product
      key={food.id}
      food={food}
      atHome={homeIds.has(food.id)}
      fresh={!buttons && fresh.includes(food.id) ? fresh.indexOf(food.id) : undefined}
      onOpen={() => { setPicked(food); setSheetOpen(true) }}
      onToggle={buttons ? (art) => void toggle(food, art) : undefined}
    />
  )

  const sorter = (
    <label className="kt-sort">
      <span>Sort</span>
      <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
        {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
    </label>
  )

  const aisle = shop?.aisles.find((a) => a.id === aisleId)
  const link = LINK.test(term)
  const searching = term.length >= 2
  const results = found && searching ? found.foods : []
  const settled = found?.term === term
  const shelf = (id: string) => (id === "dairy" || id === "meat" ? "fridge" : id === "frozen" ? "freezer" : id === "produce" || id === "bakery" ? "counter" : "pantry")

  return (
    <div className="kt" ref={root}>
      <h1 className="sr-only">Kitchen</h1>

      <div className="kt-switch-wrap">
        <div className="kt-switch" role="group" aria-label="Room">
          <button ref={homeTab} type="button" aria-pressed={room === "home"} onClick={() => enter("home")}>
            My kitchen {home && <span className="num kt-count">{home.length}</span>}
          </button>
          <button type="button" aria-pressed={room === "store"} onClick={() => enter("store")}>The store</button>
        </div>
      </div>

      <div className="kt-find">
        <input
          ref={search}
          type="search"
          aria-label="Search foods, or paste a product link"
          placeholder="Search foods or paste a link"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setPageError(null) }}
        />
        <BarcodeFlow
          date={isoToday()}
          meal={defaultMeal()}
          onLogged={() => void onLogged()}
          onFallback={() => { setQuery(""); search.current?.focus() }}
          onStock={async (id) => { await setKitchen(id, true); setFresh((now) => [...now, id]); await refresh() }}
        />
      </div>

      {pageError && <p className="kt-error" role="alert">{pageError}</p>}
      {error && <p className="kt-error" role="alert">{error}</p>}
      {!error && (!home || !shop) && <p className="kt-note">Opening your kitchen…</p>}

      {/* ── Search ── */}
      {link && (
        <div className="kt-link">
          <button type="button" className="kt-btn" data-tone="primary" disabled={reading} onClick={() => void read()}>
            {reading ? "Reading the page…" : "Read this page"}
          </button>
        </div>
      )}
      {searching && !link && home && (
        <section aria-label="Search results">
          {results.length > 0 && (
            <ul className="shelves" data-place="counter" data-stale={!settled || undefined}>{results.map((f) => product(f))}</ul>
          )}
          {!settled && results.length === 0 && !error && <p className="kt-note">Looking…</p>}
          {settled && (
            <p className="kt-note">
              {results.length === 0 ? `Nothing called “${term}”.` : "Not here?"}{" "}
              <button type="button" className="text-btn" onClick={() => onAddFood(term)}>Add it as a new food</button>
            </p>
          )}
        </section>
      )}

      {/* ── My kitchen ── */}
      {!searching && room === "home" && home && shop && (
        <>
          {home.length === 0 && (
            <div className="kt-empty">
              <h2>Your shelves are empty</h2>
              <p>Add the foods you keep on hand. They’ll be here to log in two taps, and meal suggestions will favour what you have.</p>
              <button type="button" className="kt-btn" data-tone="primary" onClick={() => enter("store")}>Go to the store</button>
            </div>
          )}
          {home.length > 1 && <div className="kt-bar">{sorter}</div>}
          {PLACES.map(({ id, label }) => {
            const foods = sorted(home.filter((f) => f.place === id), sort)
            return foods.length > 0 && (
              <section key={id} aria-label={label} className="kt-section">
                <h2>{label} <span className="num kt-count">{foods.length}</span></h2>
                <ul className="shelves" data-place={id}>{foods.map((f) => product(f, false))}</ul>
              </section>
            )
          })}
          {restock.length > 0 && (
            <section aria-label="Foods you log" className="kt-section">
              <div className="kt-head">
                <h2>Got any of these?</h2>
                <button type="button" className="text-btn" onClick={() => void addAll(restock)}>Add all {restock.length}</button>
              </div>
              <p className="kt-sub">You log them, but they’re not on your shelves.</p>
              <ul className="shelves" data-row data-place="counter">{restock.map((f) => product(f))}</ul>
            </section>
          )}
        </>
      )}

      {/* ── The store ── */}
      {!searching && room === "store" && shop && home && (
        <>
          <nav aria-label="Aisles" className="kt-aisles">
            <button type="button" aria-pressed={!aisle} onClick={() => enter("store")}>All aisles</button>
            {shop.aisles.map((a) => (
              <button key={a.id} type="button" aria-pressed={a.id === aisleId} onClick={() => enter("store", a.id)}>{a.label}</button>
            ))}
          </nav>
          {aisle ? (
            <section aria-label={aisle.label} className="kt-section">
              <div className="kt-head"><h2>{aisle.label} <span className="num kt-count">{aisle.foods.length}</span></h2>{sorter}</div>
              <ul className="shelves" data-place={shelf(aisle.id)}>{sorted(aisle.foods, sort).map((f) => product(f))}</ul>
            </section>
          ) : (
            shop.aisles.map((a) => (
              <section key={a.id} aria-label={a.label} className="kt-section">
                <div className="kt-head">
                  <h2>{a.label}</h2>
                  {a.foods.length > 3 && (
                    <button type="button" className="text-btn" aria-label={`See all ${a.foods.length} in ${a.label}`} onClick={() => enter("store", a.id)}>
                      See all {a.foods.length}
                    </button>
                  )}
                </div>
                <ul className="shelves" data-row data-place={shelf(a.id)}>{a.foods.slice(0, FRONT).map((f) => product(f))}</ul>
              </section>
            ))
          )}
        </>
      )}

      <BottomSheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <BottomSheetContent aria-label={picked?.label ?? "Product"}>
          {picked && (
            <ProductSheet
              key={picked.id}
              food={picked}
              atHome={homeIds.has(picked.id)}
              onToggle={() => { setSheetOpen(false); void toggle(picked) }}
              onLogged={(ids, text) => {
                setSheetOpen(false)
                void onLogged()
                void refresh()
                onSay(text, async () => { await deleteLogs(ids); await Promise.all([onLogged(), refresh()]) })
              }}
            />
          )}
        </BottomSheetContent>
      </BottomSheet>

      <BottomSheet open={draftOpen} onOpenChange={setDraftOpen}>
        <BottomSheetContent aria-label="Check the label">
          {draft && (
            <ImportSheet
              key={draft.keys.join()}
              draft={draft}
              onSaved={(food) => {
                setDraftOpen(false)
                setRoom("home")
                setHome((now) => [...(now ?? []).filter((f) => f.id !== food.id), food])
                setFresh((now) => [...now, food.id])
                onSay(`Added ${food.label} to your kitchen`, async () => { await stock([food], false) })
              }}
            />
          )}
        </BottomSheetContent>
      </BottomSheet>
    </div>
  )
}
