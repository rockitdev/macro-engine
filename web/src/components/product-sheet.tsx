/**
 * ProductSheet — a product in your hand: turn it over, read the label for the
 * amount you'd actually eat, then keep it at home or log it.
 */

import { useEffect, useState } from "react"

import { ApiError, getFood, logMeal } from "@/api"
import { ProductArt } from "@/components/product-art"
import { gramsFor, itemFor, startingAmount, unitsFor } from "@/lib/amounts"
import { formatGrams, formatKcal, isoToday } from "@/lib/format"
import { defaultMeal, mealLabel, MEALS, type Meal } from "@/lib/meals"
import type { Food, Portion, ShelfFood } from "@/types"

/** The shelf's own amount as a portion, so the label is right before portions load. */
function shownPortion(food: ShelfFood): Portion[] {
  const { item, grams } = food.usual
  return "unit" in item ? [{ label: item.unit, grams: grams / item.qty }] : []
}

export function ProductSheet({
  food,
  atHome,
  onToggle,
  onLogged,
}: {
  food: ShelfFood
  atHome: boolean
  onToggle: () => void
  onLogged: (logIds: number[], text: string) => void
}) {
  const shown = shownPortion(food)
  const [start] = useState(() => startingAmount({ ...food, portions: shown }, food.usual))
  const [detail, setDetail] = useState<Food | null>(null)
  const [unitId, setUnitId] = useState(start.unitId)
  const [qty, setQty] = useState(start.qty)
  const [meal, setMeal] = useState<Meal>(defaultMeal)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    getFood(food.id).then((full) => { if (active) setDetail(full) }).catch(() => { /* the shelf's amount still works */ })
    return () => { active = false }
  }, [food.id])

  const extra = (detail?.portions ?? []).filter((p) => p.label !== shown[0]?.label)
  const measured: Food = { ...food, portions: [...shown, ...extra] }
  const options = unitsFor(measured)
  const choice = (options.find((o) => o.id === unitId) ?? options[0]).choice
  const amount = Number(qty)
  const valid = Number.isFinite(amount) && amount > 0
  const grams = valid ? gramsFor(choice, amount) : 0
  const of = (per100: number | null) => (per100 == null ? null : (per100 * grams) / 100)
  const byWeight = choice.kind === "grams"

  function bump(direction: 1 | -1) {
    const step = byWeight ? 10 : 1
    const next = Math.max(step / 2, (valid ? amount : 0) + direction * step)
    setQty(String(Math.round(next * 100) / 100))
  }

  function changeUnit(id: string) {
    const next = options.find((o) => o.id === id)
    if (!next) return
    // Keep the amount on the label the same when switching to a weight.
    if (next.choice.kind === "grams") setQty(String(Math.round(grams || 100)))
    else if (next.choice.kind === "ounce") setQty(String(Math.round((grams || 28) / 28.3495 * 10) / 10))
    else setQty("1")
    setUnitId(id)
  }

  async function log() {
    if (!valid) { setError("Enter an amount greater than 0."); return }
    setBusy(true)
    setError(null)
    try {
      const result = await logMeal({
        date: isoToday(), meal, raw_text: food.label, items: [itemFor(measured, choice, amount)],
      })
      if (result.problems.length > 0) { setError(result.problems[0].reason); return }
      onLogged(result.logged.map((e) => e.log_id), `Logged ${food.label} to ${mealLabel(meal).toLowerCase()}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not log that food")
    } finally {
      setBusy(false)
    }
  }

  const origin = [food.brand, food.store && food.store !== food.brand ? `from ${food.store}` : null].filter(Boolean).join(", ")
  const rows: [string, number | null][] = [
    ["Protein", of(food.protein_g)], ["Carbs", of(food.carb_g)], ["Fibre", of(food.fiber_g)], ["Fat", of(food.fat_g)],
  ]

  return (
    <div className="ps">
      <div className="ps-stage" data-place={food.place}><ProductArt food={food} /></div>

      <div>
        <h2 className="ps-name">{food.label}</h2>
        {origin && <p className="ps-origin">{origin}</p>}
      </div>

      <div className="ps-amount">
        <button type="button" className="ps-step" aria-label="Less" onClick={() => bump(-1)}>−</button>
        <input
          aria-label="Amount" className="num" type="number" inputMode="decimal" min="0" step="any" value={qty}
          onChange={(e) => setQty(e.target.value)} onFocus={(e) => e.currentTarget.select()}
        />
        <button type="button" className="ps-step" aria-label="More" onClick={() => bump(1)}>+</button>
        <select aria-label="Unit" value={unitId} onChange={(e) => changeUnit(e.target.value)}>
          {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </div>

      <section className="ps-facts num" aria-label="Nutrition facts" data-invalid={!valid || undefined}>
        <h3>Nutrition facts</h3>
        <p className="ps-kcal"><span>Calories</span><strong>{formatKcal(of(food.kcal) ?? 0)}</strong></p>
        <dl>
          {rows.map(([name, value]) => (
            <div key={name}><dt>{name}</dt><dd>{value == null ? "not listed" : `${formatGrams(value)} g`}</dd></div>
          ))}
        </dl>
      </section>

      {error && <p className="kt-error" role="alert">{error}</p>}

      <div className="ps-actions" data-at-home={atHome}>
        <button type="button" className="kt-btn" data-tone={atHome ? undefined : "primary"} onClick={onToggle}>
          {atHome ? "Take out of kitchen" : "Add to kitchen"}
        </button>
        <div className="ps-log">
          <select aria-label="Meal" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
            {MEALS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <button type="button" className="kt-btn" data-tone={atHome ? "primary" : undefined} disabled={busy} onClick={() => void log()}>
            {busy ? "Logging…" : `Log to ${mealLabel(meal).toLowerCase()}`}
          </button>
        </div>
      </div>
    </div>
  )
}
