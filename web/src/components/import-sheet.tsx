/**
 * ImportSheet — a product page read off the web, laid out as its own label so
 * it can be checked against the package. Anything the page didn't say is left
 * blank and marked; nothing is filled in with a guess.
 */

import { useState } from "react"

import { ApiError, saveImport } from "@/api"
import { ProductArt } from "@/components/product-art"
import type { ImportDraft, ShelfFood } from "@/types"

const ROWS = [
  { key: "protein_g", label: "Protein" },
  { key: "carb_g", label: "Carbs" },
  { key: "fiber_g", label: "Fibre" },
  { key: "fat_g", label: "Fat" },
] as const

type Key = "kcal" | (typeof ROWS)[number]["key"] | "portion_grams"

const NAMES: Record<Key, string> = {
  kcal: "calories", protein_g: "protein", carb_g: "carbs", fiber_g: "fibre", fat_g: "fat", portion_grams: "the serving’s weight",
}

const text = (value: number | null) => (value == null ? "" : String(value))
/** null when blank, NaN when it isn't an amount. */
const read = (value: string) => {
  if (value.trim() === "") return null
  const number = Number(value.replace(",", "."))
  return number >= 0 ? number : NaN
}

function listed(names: string[]) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

export function ImportSheet({ draft, onSaved }: { draft: ImportDraft; onSaved: (food: ShelfFood) => void }) {
  const [name, setName] = useState(draft.name)
  const [brand, setBrand] = useState(draft.brand ?? "")
  const [store, setStore] = useState(draft.store ?? "")
  const [per100, setPer100] = useState(draft.basis === "100g")
  const [portion, setPortion] = useState(draft.portion_label ?? "1 serving")
  const [values, setValues] = useState<Record<Key, string>>({
    kcal: text(draft.kcal), protein_g: text(draft.protein_g), carb_g: text(draft.carb_g),
    fiber_g: text(draft.fiber_g), fat_g: text(draft.fat_g), portion_grams: text(draft.portion_grams),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const amounts = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, read(v)])) as Record<Key, number | null>
  const needed: Key[] = ["kcal", "protein_g", "carb_g", "fat_g", ...(per100 ? [] : ["portion_grams" as const])]
  const blank = needed.filter((key) => amounts[key] == null || (key === "portion_grams" && amounts[key] === 0))
  const wrong = (Object.keys(amounts) as Key[]).filter((key) => Number.isNaN(amounts[key]))

  // 4 kcal a gram of protein or carbs, 9 of fat. Fibre and sugar alcohols make
  // honest labels miss by a little, so only a wide miss is worth saying.
  const { kcal, protein_g, carb_g, fat_g } = amounts
  const made = 4 * (protein_g ?? 0) + 4 * (carb_g ?? 0) + 9 * (fat_g ?? 0)
  const off = blank.length === 0 && wrong.length === 0 && Math.abs(made - (kcal ?? 0)) > Math.max(25, 0.3 * (kcal ?? 0))

  const field = (key: Key, label: string) => (
    <input
      aria-label={label} className="num" inputMode="decimal" value={values[key]}
      data-blank={needed.includes(key) && blank.includes(key) || undefined}
      aria-invalid={wrong.includes(key) || undefined}
      placeholder={key === "fiber_g" ? "–" : "?"}
      onChange={(e) => setValues((now) => ({ ...now, [key]: e.target.value }))}
      onFocus={(e) => e.currentTarget.select()}
    />
  )

  async function save() {
    if (!name.trim()) { setError("Give it a name."); return }
    if (wrong.length > 0) { setError(`Enter ${listed(wrong.map((k) => NAMES[k]))} as a number.`); return }
    if (blank.length > 0) { setError(`Fill in ${listed(blank.map((k) => NAMES[k]))} from the package.`); return }
    setBusy(true)
    setError(null)
    try {
      onSaved(await saveImport({
        name: name.trim(), brand: brand.trim() || null, store: store.trim() || null,
        kcal: kcal!, protein_g: protein_g!, carb_g: carb_g!, fat_g: fat_g!, fiber_g: amounts.fiber_g,
        portion_label: amounts.portion_grams ? portion.trim() || "1 serving" : null,
        portion_grams: amounts.portion_grams || null,
        macros_are_per_portion: !per100,
        keys: draft.keys,
      }))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save that food")
      setBusy(false)
    }
  }

  async function keepSimilar(food: ShelfFood) {
    setBusy(true)
    setError(null)
    try {
      onSaved(await saveImport({ food_id: food.id, keys: draft.keys }))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add that food")
      setBusy(false)
    }
  }

  const from = draft.source === "page" ? `Read from ${draft.site}. Check it against the package.`
    : draft.source === "openfoodfacts" ? `${draft.site} doesn’t list nutrition. These numbers are from Open Food Facts, matched by barcode.`
    : `${draft.site} doesn’t list nutrition. Copy it from the package.`

  return (
    <form className="ps im" noValidate onSubmit={(e) => { e.preventDefault(); void save() }}>
      <div className="ps-stage" data-place="counter"><ProductArt food={{ name, label: name, brand: brand || null, aisle: "" }} /></div>

      {draft.similar && (
        <div className="im-similar">
          <p>You already have <strong>{draft.similar.label}</strong>, {Math.round(draft.similar.usual.kcal)} calories and {Math.round(draft.similar.usual.protein_g)} g protein in {Math.round(draft.similar.usual.grams)} g.</p>
          <button type="button" className="kt-btn" disabled={busy} onClick={() => void keepSimilar(draft.similar!)}>Use that one</button>
        </div>
      )}

      <div className="im-names">
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Brand<input value={brand} onChange={(e) => setBrand(e.target.value)} /></label>
        <label>Store<input value={store} onChange={(e) => setStore(e.target.value)} /></label>
      </div>

      <section className="ps-facts num" aria-label="Nutrition facts">
        <h3>Nutrition facts</h3>
        <div className="im-per">
          <label><input type="radio" name="per" checked={!per100} onChange={() => setPer100(false)} />Per serving</label>
          <label><input type="radio" name="per" checked={per100} onChange={() => setPer100(true)} />Per 100 g</label>
        </div>
        <div className="im-serving">
          <span>{per100 ? "One serving is" : "Serving"}</span>
          <input aria-label="Serving" value={portion} onChange={(e) => setPortion(e.target.value)} />
          {field("portion_grams", "Serving weight in grams")}<span>g</span>
        </div>
        <div className="ps-kcal"><span>Calories</span>{field("kcal", "Calories")}</div>
        <dl>
          {ROWS.map(({ key, label }) => (
            <div key={key}><dt>{label}</dt><dd>{field(key, `${label} in grams`)} g</dd></div>
          ))}
        </dl>
      </section>

      <p className="im-from">{from}</p>
      {off && <p className="im-warn">Protein, carbs and fat here come to about {Math.round(made)} calories, not {Math.round(kcal ?? 0)}. One of these may be wrong.</p>}
      {error && <p className="kt-error" role="alert">{error}</p>}

      <div className="ps-actions">
        <button type="submit" className="kt-btn" data-tone="primary" disabled={busy}>{busy ? "Adding…" : "Add to kitchen"}</button>
      </div>
    </form>
  )
}
