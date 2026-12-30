import type { Account, Assumptions, IncomeStream, Profile } from '../types';
import type { CountryCode } from '../countries';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Named plans.
 *
 * The open plan's numbers live in the app's own storage keys, as typed. The
 * library holds every plan as last saved and, for a plan that isn't open,
 * the edits it was left with. So `edits` is never set on the open plan: its
 * edits are whatever the working numbers differ by.
 *
 * Every change here goes the same way: `closeAll` folds the working numbers
 * into the list, the list is changed, and `openFrom` takes a plan's numbers
 * back out. The functions are pure; the app writes the result to storage in
 * one go.
 */
export interface PlanData {
  country: CountryCode;
  profile: Profile;
  accounts: Account[];
  incomeStreams: IncomeStream[];
  assumptions: Assumptions;
}

export interface SavedPlan {
  id: string;
  name: string;
  saved: PlanData;
  edits?: PlanData;
  /**
   * `saved` is a set of starting numbers the user never saved. Such a plan
   * is dropped once it is left without having been changed.
   */
  sample?: true;
}

export interface PlanLibrary {
  version: 1;
  openId: string;
  plans: SavedPlan[];
}

/** The library with the open plan's numbers beside it. */
export interface OpenPlans {
  library: PlanLibrary;
  working: PlanData;
}

export const DEFAULT_PLAN_NAME = 'My plan';
export const MAX_PLAN_NAME = 60;

/** One line, trimmed and capped. May be empty. */
export function cleanPlanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_PLAN_NAME).trim();
}

const nameKey = (name: string) => cleanPlanName(name).toLowerCase();

export function findByName(name: string, plans: SavedPlan[]): SavedPlan | undefined {
  return plans.find(plan => nameKey(plan.name) === nameKey(name));
}

/** The name, or "name (2)", "name (3)"… if a plan already has it. */
export function uniquePlanName(name: string, plans: SavedPlan[]): string {
  const base = cleanPlanName(name) || DEFAULT_PLAN_NAME;
  if (!findByName(base, plans)) return base;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = `${base.slice(0, MAX_PLAN_NAME - suffix.length).trim()}${suffix}`;
    if (!findByName(candidate, plans)) return candidate;
  }
}

/**
 * A field holding what leaving it unset means: the forms write these when a
 * choice is made and taken back (a couple switched back to one person, a
 * spending change added and removed, a salary cleared).
 */
function isUnsetValue(key: string, value: unknown): boolean {
  return (
    value === undefined ||
    (key === 'spendingMode' && value === 'withdrawalRate') ||
    (key === 'incomeSplitting' && value === false) ||
    (key === 'salary' && value === 0) ||
    (key === 'spendingSteps' && Array.isArray(value) && value.length === 0)
  );
}

/** Keys sorted and unset fields left out, so equal plans give equal text. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, v]) => !isUnsetValue(key, v))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, v]) => [key, canonical(v)])
  );
}

/** Whether two plans have the same inputs. */
export function samePlan(a: PlanData, b: PlanData): boolean {
  return a === b || JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** A plan's numbers as last seen: its edits if it has any. */
export const currentData = (plan: SavedPlan): PlanData => plan.edits ?? plan.saved;

/** Every plan with its edits, the open one's taken from the working numbers. */
export function closeAll({ library, working }: OpenPlans): SavedPlan[] {
  return library.plans.map(plan => {
    if (plan.id !== library.openId) return plan;
    const closed = { ...plan };
    if (samePlan(working, plan.saved)) delete closed.edits;
    else closed.edits = working;
    return closed;
  });
}

/** Opens one of the plans, dropping any other that is still an untouched sample. */
export function openFrom(plans: SavedPlan[], id: string): OpenPlans {
  const target = plans.find(plan => plan.id === id) ?? plans[0];
  const opened = { ...target };
  delete opened.edits;
  return {
    library: {
      version: 1,
      openId: target.id,
      plans: plans
        .filter(plan => plan.id === target.id || !plan.sample || plan.edits)
        .map(plan => (plan.id === target.id ? opened : plan)),
    },
    working: currentData(target),
  };
}

export function switchPlan(state: OpenPlans, id: string): OpenPlans {
  return openFrom(closeAll(state), id);
}

const replaceOpen = (state: OpenPlans, change: (plan: SavedPlan) => SavedPlan): OpenPlans => ({
  ...state,
  library: {
    ...state.library,
    plans: state.library.plans.map(plan => (plan.id === state.library.openId ? change(plan) : plan)),
  },
});

/** Makes the working numbers the open plan's saved ones. */
export function savePlan(state: OpenPlans, name?: string): OpenPlans {
  return replaceOpen(state, plan => ({ id: plan.id, name: name ?? plan.name, saved: state.working }));
}

export function renamePlan(state: OpenPlans, name: string): OpenPlans {
  return replaceOpen(state, plan => ({ ...plan, name }));
}

/** Puts the working numbers in a new plan and opens it; the old one goes back to how it was saved. */
export function savePlanAsNew(state: OpenPlans, name: string, id: string): OpenPlans {
  const { plans, openId } = state.library;
  const at = plans.findIndex(plan => plan.id === openId) + 1;
  return openFrom([...plans.slice(0, at), { id, name, saved: state.working }, ...plans.slice(at)], id);
}

export function revertPlan(state: OpenPlans): OpenPlans {
  return openFrom(state.library.plans, state.library.openId);
}

/** Adds a plan at the end, or at `index`, and opens it if asked. */
export function addPlan(state: OpenPlans, plan: SavedPlan, open: boolean, index?: number): OpenPlans {
  const plans = closeAll(state);
  plans.splice(index ?? plans.length, 0, plan);
  return openFrom(plans, open ? plan.id : state.library.openId);
}

/**
 * Deletes a plan. If it was open, its nearest neighbour for the same country
 * opens (the one before it first), or `fallback` when there is none.
 */
export function deletePlan(state: OpenPlans, id: string, fallback: SavedPlan): OpenPlans {
  const plans = closeAll(state);
  const index = plans.findIndex(plan => plan.id === id);
  if (index === -1) return state;
  const rest = plans.filter(plan => plan.id !== id);
  if (id !== state.library.openId) return openFrom(rest, state.library.openId);
  const sameCountry = (plan: SavedPlan) => currentData(plan).country === state.working.country;
  const next = [...plans.slice(0, index).reverse(), ...plans.slice(index + 1)].find(sameCountry);
  return next ? openFrom(rest, next.id) : openFrom([...rest, fallback], fallback.id);
}

/**
 * Undoes a delete: puts the plan back at `index` and opens it. A plan that
 * took its name meanwhile (the sample that opened in its place, since
 * edited) is numbered, so names stay unique.
 */
export function restorePlan(state: OpenPlans, plan: SavedPlan, index: number): OpenPlans {
  const plans = closeAll(state);
  const clash = findByName(plan.name, plans);
  const renamed = clash
    ? plans.map(other => (other === clash ? { ...other, name: uniquePlanName(plan.name, [...plans, plan]) } : other))
    : plans;
  renamed.splice(index, 0, plan);
  return openFrom(renamed, plan.id);
}

/** A plan read from a file, named. */
export interface IncomingPlan {
  name: string;
  saved: PlanData;
  edits?: PlanData;
}

/** The plan an incoming one would replace: same name, same country, not an untouched sample. */
function conflictWith(incoming: IncomingPlan, plans: SavedPlan[]): SavedPlan | undefined {
  const existing = findByName(incoming.name, plans);
  if (!existing || (existing.sample && !existing.edits)) return undefined;
  return currentData(existing).country === incoming.saved.country ? existing : undefined;
}

/** Names of the incoming plans the library already has. */
export function importConflicts(state: OpenPlans, incoming: IncomingPlan[]): string[] {
  const plans = closeAll(state);
  return incoming.flatMap(plan => conflictWith(plan, plans)?.name ?? []);
}

/**
 * Adds the incoming plans. One whose name is taken replaces that plan, or is
 * numbered and kept beside it. A single plan is opened, except that one for
 * the other country isn't when it replaced something: opening it reloads the
 * page, which would take the undo away.
 */
export function importPlans(
  state: OpenPlans,
  incoming: IncomingPlan[],
  onConflict: 'replace' | 'keep',
  newId: () => string
): OpenPlans {
  const before = closeAll(state);
  // An untouched sample gives its name up: it is about to be dropped.
  const isUntouched = (plan: SavedPlan) => Boolean(plan.sample && !plan.edits);
  const plans = [...before];
  const taken = new Set<string>();
  const touched: string[] = [];
  for (const { name, saved, edits } of incoming) {
    const existing = onConflict === 'replace' ? conflictWith({ name, saved }, before) : undefined;
    if (existing && !taken.has(existing.id)) {
      taken.add(existing.id);
      plans[plans.findIndex(plan => plan.id === existing.id)] = {
        id: existing.id,
        name: existing.name,
        saved,
        ...(edits && { edits }),
      };
      touched.push(existing.id);
    } else {
      const id = newId();
      plans.push({
        id,
        name: uniquePlanName(name, plans.filter(plan => !isUntouched(plan))),
        saved,
        ...(edits && { edits }),
      });
      touched.push(id);
    }
  }
  const openPlan = plans.find(plan => plan.id === state.library.openId)!;
  const first = plans.find(plan => plan.id === touched[0]);
  // Opening the other country's plan reloads, which takes the undo away, so
  // it never happens after a replace, even from an untouched sample.
  const keepsUndo = taken.size === 0 || (first !== undefined && currentData(first).country === state.working.country);
  const opens = first !== undefined && keepsUndo && (isUntouched(openPlan) || incoming.length === 1);
  return openFrom(plans, opens ? first.id : openPlan.id);
}

/**
 * Undoes an import, given the state just before it and just after: the plans
 * it added go, the ones it replaced come back as they were, and a sample it
 * dropped returns. Everything else stays as it is now, so a change made
 * since the import (to a plan it didn't touch) is kept.
 */
export function undoImport(now: OpenPlans, before: OpenPlans, after: OpenPlans): OpenPlans {
  const earlier = closeAll(before);
  const earlierById = new Map(earlier.map(plan => [plan.id, plan]));
  const afterById = new Map(after.library.plans.map(plan => [plan.id, plan]));
  const wasReplaced = (id: string) => {
    const was = earlierById.get(id);
    const became = afterById.get(id);
    return was !== undefined && became !== undefined && was.saved !== became.saved;
  };
  const wasAdded = (id: string) => afterById.has(id) && !earlierById.has(id);
  const plans = closeAll(now)
    .filter(plan => !wasAdded(plan.id))
    .map(plan => (wasReplaced(plan.id) ? earlierById.get(plan.id)! : plan));
  earlier.forEach((plan, index) => {
    if (!afterById.has(plan.id) && !plans.some(other => other.id === plan.id)) plans.splice(index, 0, plan);
  });
  const stillOpen = plans.some(plan => plan.id === now.library.openId);
  return openFrom(plans, stillOpen ? now.library.openId : before.library.openId);
}

/**
 * US plans from before income streams keep Social Security in the profile
 * fields that are now Canada's CPP. Moves it to a stream, so it isn't counted
 * beside the default one. Returns the same object when there is nothing to do.
 */
export function withoutLegacyBenefits(plan: PlanData): PlanData {
  const { profile, incomeStreams } = plan;
  const benefit = profile.socialSecurityBenefit;
  if (plan.country !== 'US' || !benefit || benefit <= 0) return plan;
  const migrated = { ...profile };
  delete migrated.socialSecurityBenefit;
  delete migrated.socialSecurityStartAge;
  return {
    ...plan,
    profile: migrated,
    incomeStreams: incomeStreams.some(s => s.taxTreatment === 'social_security')
      ? incomeStreams
      : [
          ...incomeStreams,
          {
            id: 'legacy-social-security',
            name: 'Social Security',
            monthlyAmount: benefit / 12,
            startAge: profile.socialSecurityStartAge ?? 67,
            taxTreatment: 'social_security',
          },
        ],
  };
}

/** The working numbers as storage entries. */
export function planEntries(plan: PlanData): Record<string, string> {
  return {
    [STORAGE_KEYS.country]: plan.country,
    [STORAGE_KEYS.profile]: JSON.stringify(plan.profile),
    [STORAGE_KEYS.accounts]: JSON.stringify(plan.accounts),
    [STORAGE_KEYS.incomeStreams]: JSON.stringify(plan.incomeStreams),
    [STORAGE_KEYS.assumptions]: JSON.stringify(plan.assumptions),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPlanData = (value: unknown): value is PlanData =>
  isRecord(value) &&
  (value.country === 'US' || value.country === 'CA') &&
  isRecord(value.profile) &&
  isRecord(value.assumptions) &&
  Array.isArray(value.accounts) &&
  Array.isArray(value.incomeStreams);

/** The stored library, or null when there is none that can be read. */
export function parseLibrary(text: string | null): PlanLibrary | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || !Array.isArray(raw.plans)) return null;
  const plans = raw.plans.filter(
    (plan): plan is SavedPlan =>
      isRecord(plan) &&
      typeof plan.id === 'string' &&
      typeof plan.name === 'string' &&
      isPlanData(plan.saved) &&
      (plan.edits === undefined || isPlanData(plan.edits))
  );
  if (plans.length === 0) return null;
  const openId = plans.some(plan => plan.id === raw.openId) ? (raw.openId as string) : plans[0].id;
  return { version: 1, openId, plans };
}

/**
 * The first library: the numbers already in the browser, as one saved plan,
 * or the starting numbers for a new visitor. The id is fixed so that two tabs
 * opened at once make the same library.
 */
export function firstLibrary(working: PlanData, isNewVisitor: boolean): PlanLibrary {
  const plan: SavedPlan = { id: 'first', name: DEFAULT_PLAN_NAME, saved: withoutLegacyBenefits(working) };
  return { version: 1, openId: plan.id, plans: [isNewVisitor ? { ...plan, sample: true } : plan] };
}
