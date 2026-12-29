/** Units a food can be measured in, and turning an amount of one into grams. */

import { formatGrams } from "@/lib/format"
import type { Food, Usual } from "@/types"

export const OUNCE = 28.3495

export type Choice =
  | { kind: "portion"; label: string; grams: number }
  | { kind: "usual"; grams: number }
  | { kind: "grams" }
  | { kind: "ounce" }

export type UnitOption = { id: string; label: string; choice: Choice }

export function unitsFor(food: Food): UnitOption[] {
  const options: UnitOption[] = []
  if (food.matched_alias && food.alias_default_grams) {
    options.push({
      id: "usual",
      label: `Usual (${formatGrams(food.alias_default_grams)} g)`,
      choice: { kind: "usual", grams: food.alias_default_grams },
    })
  }
  for (const portion of food.portions ?? []) {
    options.push({
      id: `portion:${portion.label}`,
      label: `${portion.label} (${formatGrams(portion.grams)} g)`,
      choice: { kind: "portion", label: portion.label, grams: portion.grams },
    })
  }
  options.push({ id: "grams", label: "Grams", choice: { kind: "grams" } })
  options.push({ id: "ounce", label: "Ounces", choice: { kind: "ounce" } })
  return options
}

export function gramsFor(choice: Choice, qty: number) {
  if (choice.kind === "portion" || choice.kind === "usual") return qty * choice.grams
  if (choice.kind === "ounce") return qty * OUNCE
  return qty
}

export function itemFor(food: Food, choice: Choice, qty: number) {
  if (choice.kind === "portion") return { food_id: food.id, qty, unit: choice.label }
  if (choice.kind === "usual") return { food_id: food.id, grams: choice.grams * qty }
  if (choice.kind === "ounce") return { food_id: food.id, qty, unit: "ounce" }
  return { food_id: food.id, qty, unit: "g" }
}

/** Unit + amount to start from: the usual amount when there is one. */
export function startingAmount(food: Food, usual?: Usual) {
  const options = unitsFor(food)
  if (usual && "unit" in usual.item) {
    const id = `portion:${usual.item.unit}`
    if (options.some((o) => o.id === id)) return { unitId: id, qty: String(usual.item.qty) }
  }
  if (usual) return { unitId: "grams", qty: String(usual.grams) }
  return {
    unitId: options[0]?.id ?? "grams",
    qty: options[0]?.choice.kind === "grams" ? "100" : "1",
  }
}
