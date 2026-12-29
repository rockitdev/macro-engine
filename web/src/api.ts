import type { ActivitySummary, BarcodeFood, CheckIn, Day, Entry, FitMacroBudget, FitMealResult, Food, ImportDraft, MealResult, Month, NewFood, Pick, Plan, Profile, Progress, Recipe, RecipeResult, ShelfFood, Shop, Targets, Week, Workout } from "./types"

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err
    throw new ApiError(
      "The tracker isn't running. Start it with python -m macro_engine.http_api",
    )
  }
  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      throw new ApiError(`Unexpected response (${response.status})`)
    }
  }
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${response.status})`
    throw new ApiError(message)
  }
  return data as T
}

export function getDay(date: string) {
  return request<Day>(`/api/day?date=${encodeURIComponent(date)}`)
}

export function setDayComplete(date: string, complete: boolean) {
  return request<{ date: string; complete: boolean }>("/api/day/complete", {
    method: "POST",
    body: JSON.stringify({ date, complete }),
  })
}

export function getWeek(date: string) {
  return request<Week>(`/api/week?date=${encodeURIComponent(date)}`)
}

export function getMonth(date: string) {
  return request<Month>(`/api/month?date=${encodeURIComponent(date)}`)
}

export function getSettings() {
  return request<{ week_starts_on: string; meals_per_day: number }>("/api/settings")
}

export function setWeekStart(day: string) {
  return request<{ week_starts_on: string }>("/api/settings", {
    method: "POST",
    body: JSON.stringify({ week_starts_on: day }),
  })
}

export function setMealsPerDay(n: number) {
  return request<{ meals_per_day: number }>("/api/settings", {
    method: "POST",
    body: JSON.stringify({ meals_per_day: n }),
  })
}

export function searchFoods(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ q: query, limit: "8" })
  return request<Food[]>(`/api/foods?${params}`, { signal })
}

export function getFood(id: number) {
  return request<Food>(`/api/foods/${id}`)
}

export function logMeal(body: {
  date: string
  meal?: string | null
  raw_text?: string
  items: Record<string, unknown>[]
}) {
  return request<MealResult>("/api/meals", {
    method: "POST",
    body: JSON.stringify(body),
  })
}

export function deleteLog(id: number) {
  return request<{ deleted: boolean }>(`/api/log/${id}`, { method: "DELETE" })
}

export function setLogMeal(id: number, meal: string | null) {
  return request<{ log_id: number; meal: string | null }>(`/api/log/${id}`, {
    method: "POST",
    body: JSON.stringify({ meal }),
  })
}

export function setLogAmount(id: number, change: { grams: number } | { scale: number }) {
  return request<Entry>(`/api/log/${id}`, { method: "POST", body: JSON.stringify(change) })
}

export function duplicateLog(id: number) {
  return request<Entry>(`/api/log/${id}/duplicate`, { method: "POST" })
}

/** Several entries at once. Deleted entries can be brought back with restoreLogs. */
export function moveLogs(ids: number[], meal: string | null) {
  return request<{ moved: number }>("/api/log/batch", {
    method: "POST",
    body: JSON.stringify({ ids, action: "move", meal }),
  })
}

export function duplicateLogs(ids: number[]) {
  return request<{ entries: Entry[] }>("/api/log/batch", {
    method: "POST",
    body: JSON.stringify({ ids, action: "duplicate" }),
  })
}

export function deleteLogs(ids: number[]) {
  return request<{ deleted: number[] }>("/api/log/batch", {
    method: "POST",
    body: JSON.stringify({ ids, action: "delete" }),
  })
}

export function restoreLogs(ids: number[]) {
  return request<{ entries: Entry[] }>("/api/log/batch", {
    method: "POST",
    body: JSON.stringify({ ids, action: "restore" }),
  })
}

/** Copy another day's entries onto `to_date`. `meals` limits it (null = entries with no meal). */
export function copyDay(body: { from_date: string; to_date: string; meals?: (string | null)[] }) {
  return request<{ date: string; from_date: string; entries: Entry[] }>("/api/log/copy", {
    method: "POST",
    body: JSON.stringify(body),
  })
}

/** The most recent day before `before` with anything logged, if there is one. */
export function getLastLoggedDay(before: string) {
  return request<{ date: string | null }>(`/api/log/last-day?before=${encodeURIComponent(before)}`)
}

// ── Quick logging: usuals, My Kitchen, recipes ──────────────────────────────

export function getUsuals(meal: string, date: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ meal, date, limit: "12" })
  return request<{ usual: Pick[] }>(`/api/picks?${params}`, { signal })
}

export function getKitchen(date: string, signal?: AbortSignal) {
  return request<{ foods: Pick[] }>(`/api/kitchen?date=${encodeURIComponent(date)}`, { signal })
}

export function setKitchen(foodId: number, inKitchen: boolean) {
  return request<Food>(`/api/foods/${foodId}/kitchen`, {
    method: "POST",
    body: JSON.stringify({ in_kitchen: inKitchen }),
  })
}

/** The Kitchen tab: what's at home, the store's aisles, and search over every food. */
export function getShelves(date: string) {
  return request<{ foods: ShelfFood[] }>(`/api/store/kitchen?date=${encodeURIComponent(date)}`)
}

export function getShop() {
  return request<Shop>("/api/store")
}

export function searchShop(query: string, signal?: AbortSignal) {
  return request<{ foods: ShelfFood[] }>(`/api/store/search?q=${encodeURIComponent(query)}`, { signal })
}

/** A page the phone's Shortcut shared. */
export function getSharedPage(key: string) {
  return request<ImportDraft>(`/api/import/page/${encodeURIComponent(key)}`)
}

export function readLink(url: string) {
  return request<ImportDraft>("/api/import/link", { method: "POST", body: JSON.stringify({ url }) })
}

/** Save a checked draft and put it in the kitchen. */
export function saveImport(body: (Omit<NewFood, "alias"> | { food_id: number }) & { keys: string[] }) {
  return request<ShelfFood>("/api/import/food", { method: "POST", body: JSON.stringify(body) })
}

export function getRecipes(signal?: AbortSignal) {
  return request<{ recipes: Recipe[]; cookbooks_available?: boolean }>("/api/recipes", { signal })
}

export function getRecipe(id: number) {
  return request<Recipe>(`/api/recipes/${id}`)
}

export function createRecipe(body: { name: string; servings: number; log_ids: number[] }) {
  return request<RecipeResult>("/api/recipes", { method: "POST", body: JSON.stringify(body) })
}

export function updateRecipe(id: number, body: { name?: string; servings?: number; remove_item_ids?: number[] }) {
  return request<RecipeResult>(`/api/recipes/${id}`, { method: "POST", body: JSON.stringify(body) })
}

export function deleteRecipe(id: number) {
  return request<{ deleted: boolean }>(`/api/recipes/${id}`, { method: "DELETE" })
}

export function setTargets(body: {
  kcal: number
  protein_g: number
  carb_g: number
  fat_g: number
  fiber_g: number | null
  effective_date: string
}) {
  return request<Targets>("/api/targets", {
    method: "POST",
    body: JSON.stringify(body),
  })
}

export function addFood(body: NewFood) {
  return request<{ food_id: number }>("/api/foods", {
    method: "POST",
    body: JSON.stringify(body),
  })
}

export function addAlias(body: {
  phrase: string
  food_id: number
  default_grams?: number | null
}) {
  return request<{ phrase: string }>("/api/aliases", {
    method: "POST",
    body: JSON.stringify(body),
  })
}

export function getChains() {
  return request<{ chains: string[] }>("/api/chains")
}

export function lookupBarcode(code: string) {
  return request<BarcodeFood>(`/api/barcode/${encodeURIComponent(code)}`)
}

/** The food a scanned product is saved as, created on the first scan. The
 *  barcode is kept as an alias, so scanning it again finds the same food. */
export async function foodIdForBarcode(food: BarcodeFood) {
  const [existing] = await searchFoods(food.barcode)
  if (existing?.matched_alias) return existing.id
  const created = await addFood({
    name: food.name,
    kcal: food.kcal ?? 0,
    protein_g: food.protein_g ?? 0,
    carb_g: food.carb_g ?? 0,
    fat_g: food.fat_g ?? 0,
    fiber_g: food.fiber_g,
    brand: food.brand,
    portion_label: food.portion_label,
    portion_grams: food.portion_grams,
    macros_are_per_portion: false, // Open Food Facts macros are always per 100 g
    alias: food.barcode,
  })
  return created.food_id
}

export function fitMeal(body: {
  restaurant: string
  remaining?: FitMacroBudget | null
  date?: string
  meals_per_day?: number | null
  meals_left?: number | null
  include_treats?: boolean
}) {
  return request<FitMealResult>("/api/fit-meal", {
    method: "POST",
    body: JSON.stringify(body),
  })
}

// ── Coaching ────────────────────────────────────────────────────────────────

export function getProgress(date: string) {
  return request<Progress>(`/api/progress?date=${encodeURIComponent(date)}`)
}

export function saveProfile(body: Omit<Partial<Profile>, "daily_activity" | "strength_days_per_week" | "strength_minutes_per_session" | "goal_loss_kg"> & {
  age?: number
  height_in?: number
  daily_activity?: Profile["daily_activity"] | ""
  strength_days_per_week?: number | ""
  strength_minutes_per_session?: number | ""
  goal_loss_kg?: number | ""
}) {
  return request<Profile>("/api/profile", { method: "POST", body: JSON.stringify(body) })
}

export function logMetrics(body: {
  date: string
  weight?: number
  unit?: "kg" | "lb"
  body_fat_pct?: number
  waist?: number
  length_unit?: "cm" | "in"
}) {
  return request<Record<string, unknown>>("/api/metrics", { method: "POST", body: JSON.stringify(body) })
}

export function planTargets(body: {
  goal: "cut" | "maintain" | "reverse"
  rate_pct?: number
  date: string
  apply?: boolean
  pace?: string
}) {
  return request<Plan>("/api/plan", { method: "POST", body: JSON.stringify(body) })
}

export function checkIn(body: {
  date: string
  flags?: Record<string, boolean>
  apply?: boolean
}) {
  return request<CheckIn>("/api/checkin", { method: "POST", body: JSON.stringify(body) })
}

// ── Activity ────────────────────────────────────────────────────────────────

export function setActivitySettings(body: { source?: string; timezone?: string }) {
  return request<{ timezone: string; source: ActivitySummary["source"] }>("/api/activity/settings", {
    method: "POST",
    body: JSON.stringify(body),
  })
}

export type ManualWorkout = {
  date: string
  type: string
  duration_minutes: number
  start_time?: string | null
  note?: string | null
}

export function addWorkout(body: ManualWorkout) {
  return request<Workout>("/api/workouts", { method: "POST", body: JSON.stringify(body) })
}

export function updateWorkout(id: number, body: Partial<ManualWorkout>) {
  return request<Workout>(`/api/workouts/${id}`, { method: "POST", body: JSON.stringify(body) })
}

export function deleteWorkout(id: number) {
  return request<{ deleted: boolean }>(`/api/workouts/${id}`, { method: "DELETE" })
}

type PlannerMacros = { kcal: number; protein_g: number; carb_g: number; fat_g: number; fiber_g: number | null }
export type MealChoice = {
  id: string; title: string; book: string; minutes: number | null; ready: number; kitchen_matches: string[]
  macros: PlannerMacros; portion: PlannerMacros; after: Partial<PlannerMacros>
}
export type CookbookPlan = {
  id: number; recipe_id: string; title: string; date: string; meal: string; servings: number; macros: PlannerMacros
}
export type MealBoard = {
  choices: MealChoice[]; count: number; meal_kcal: number | null; slots: number
  plans: CookbookPlan[]; prep_list: { id: string; title: string; needed: number }[]; prepared: { id: string; title: string; servings: number }[]
}
export function getMealBoard(params: URLSearchParams, signal: AbortSignal) {
  return request<MealBoard>(`/api/meal-planner?${params}`, { signal })
}
export type CookbookAction = {
  action: "eat" | "prep" | "plan" | "discard" | "remove_plan"; recipe_id?: string
  date?: string; meal?: string; servings?: number; plan_id?: number; use_prepared?: boolean; days?: number
}
export function actOnMeal(body: CookbookAction, request_id: string) {
  return request<{ action: string }>("/api/meal-planner", {
    method: "POST", body: JSON.stringify({ ...body, request_id }),
  })
}
