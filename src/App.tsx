import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Account, Profile, Assumptions, IncomeStream } from './types';
import { DEFAULT_PROFILE, DEFAULT_ASSUMPTIONS, DEFAULT_INCOME_STREAMS } from './utils/constants';
import { createDefaultAccounts, getCountryDefaultPlan } from './utils/defaultPlan';
import { STORAGE_KEYS } from './utils/storageKeys';
import {
  buildPlansFile,
  buildScenario,
  checkScenarioFileSize,
  downloadJson,
  parsePlanFile,
  plansFilename,
  scenarioFilename,
} from './utils/export';
import {
  DEFAULT_PLAN_NAME,
  addPlan,
  cleanPlanName,
  closeAll,
  currentData,
  deletePlan,
  findByName,
  firstLibrary,
  importConflicts,
  importPlans,
  restorePlan,
  undoImport,
  parseLibrary,
  planEntries,
  renamePlan,
  revertPlan,
  samePlan,
  savePlan,
  savePlanAsNew,
  switchPlan,
  uniquePlanName,
  withoutLegacyBenefits,
  type IncomingPlan,
  type OpenPlans,
  type PlanData,
  type PlanLibrary,
  type SavedPlan,
} from './utils/savedPlans';
import { describeChanges, evaluatePlan, planFigures } from './utils/planCompare';
import { useRetirementCalc } from './hooks/useRetirementCalc';
import { useLocalStorage, useReloadOnStorageChange, useStorageFailure } from './hooks/useLocalStorage';
import {
  dismissStorageFailure,
  reportStorageFailure,
  writeStorageEntries,
} from './utils/storageWrite';
import { useTheme } from './hooks/useTheme';
import { CountryProvider, useCountry } from './contexts/CountryContext';
import { getCountryConfig, type CountryCode, type CountryConfig } from './countries';
import { resolvePlanInputs } from './utils/planInputs';
import { calculatePlanFixes, type PlanInputs } from './utils/planFixes';
import { startingRiskSpending, toRiskPlan } from './utils/riskModel';
import { accumulationInTodaysDollars, retirementInTodaysDollars } from './utils/todaysDollars';
import { useRisk } from './hooks/useRisk';
import { Layout } from './components/Layout';
import { AccountList } from './components/AccountList';
import { ProfileForm } from './components/ProfileForm';
import { AssumptionsForm } from './components/AssumptionsForm';
import { IncomeStreamList } from './components/IncomeStreamList';
import { SummaryCards } from './components/SummaryCards';
import { PlanFixes } from './components/PlanFixes';
import { ComparePlans, type CompareOption } from './components/ComparePlans';
import { PlanNameDialog, type NameRequest } from './components/PlanNameDialog';
import { RiskModeling, RiskSummary } from './components/RiskModeling';
import { ChartAccumulation } from './components/ChartAccumulation';
import { ChartDrawdown } from './components/ChartDrawdown';
import { ChartIncome } from './components/ChartIncome';
import { ChartTax } from './components/ChartTax';
import { ChartComposition } from './components/ChartComposition';
import { MethodologyPanel } from './components/MethodologyPanel';
import { DataTableAccumulation } from './components/DataTableAccumulation';
import { DataTableWithdrawal } from './components/DataTableWithdrawal';
import { PrintReport } from './components/PrintReport';
import { SidebarSection } from './components/SidebarSection';
import { revealTop } from './utils/pageScroll';
import { UndoToast, type UndoNotice } from './components/UndoToast';
import { AgesCallout } from './components/AgesCallout';
import { Figure } from './components/Figure';
import { Modal } from './components/Modal';
import { useRetained } from './hooks/useRetained';
import { createSettlingState, useSettledValue } from './hooks/settlingState';
import { LiveValue, SettlingSegmentedControl, TabPanelFrame } from './components/SettlingControls';
import { LENS_REST_MS } from './components/lens';
import { v4 as uuidv4 } from 'uuid';
import { checkContributionLimits } from './countries/usa/contributionLimits';
import {
  RETURN_SCENARIO_LABELS,
  describeAdjustment,
  returnAdjustment,
} from './utils/returnScenarios';
import type { ReturnScenario } from './types';

/** Fill in a stored profile's missing country and region. */
function withProfileCountry(
  profile: Profile,
  country: CountryCode,
  countryConfig: CountryConfig
): Profile {
  if (profile.country && profile.region) return profile;
  return {
    ...profile,
    country: profile.country ?? country,
    region:
      profile.region ||
      countryConfig.getDefaultProfile().region ||
      (country === 'US' ? DEFAULT_PROFILE.region : ''),
  };
}

/** A new plan with a country's default accounts, profile and income streams. */
function samplePlan(country: CountryCode, assumptions: Assumptions, plans: SavedPlan[], id: string = uuidv4()): SavedPlan {
  return {
    id,
    // An untouched sample is about to be dropped, so its name is free.
    name: uniquePlanName(DEFAULT_PLAN_NAME, plans.filter(plan => !plan.sample || plan.edits)),
    saved: { country, ...getCountryDefaultPlan(country), assumptions },
    sample: true,
  };
}

/** A library and its open plan as storage entries. */
function openPlansEntries({ library, working }: OpenPlans): Record<string, string> {
  return { [STORAGE_KEYS.plans]: JSON.stringify(library), ...planEntries(working) };
}

/** The library and open plan as stored, or null if they can't be read. */
function readOpenPlans(): OpenPlans | null {
  try {
    const library = parseLibrary(localStorage.getItem(STORAGE_KEYS.plans));
    const country = localStorage.getItem(STORAGE_KEYS.country);
    const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');
    const working = {
      country,
      profile: read(STORAGE_KEYS.profile),
      accounts: read(STORAGE_KEYS.accounts),
      incomeStreams: read(STORAGE_KEYS.incomeStreams),
      assumptions: read(STORAGE_KEYS.assumptions),
    };
    if (!library || (country !== 'US' && country !== 'CA') || Object.values(working).some(value => !value)) return null;
    const profile = withProfileCountry(working.profile, country, getCountryConfig(country));
    return { library, working: { ...working, country, profile } };
  } catch {
    return null;
  }
}

/**
 * Write the entries all or nothing, then reload. If the browser refuses, the
 * old plan is left in place, and the failure is reported instead.
 */
function writePlanAndReload(entries: Record<string, string>): boolean {
  const result = writeStorageEntries(localStorage, entries);
  if (!result.ok) {
    console.warn('Could not save the plan:', result.error);
    reportStorageFailure();
    return false;
  }
  window.location.reload();
  return true;
}

/** The library as stored. The first time, the numbers already here become its one plan. */
function loadLibrary(working: PlanData): PlanLibrary {
  let isNewVisitor = true;
  try {
    const stored = parseLibrary(localStorage.getItem(STORAGE_KEYS.plans));
    if (stored) return stored;
    isNewVisitor = localStorage.getItem(STORAGE_KEYS.accounts) === null;
  } catch {
    // Unreadable storage: start as for a new visitor.
  }
  return firstLibrary(working, isNewVisitor);
}

/** The list with a deleted item put back where it was. */
function restoreAt<T extends { id: string }>(list: T[], item: T, index: number): T[] {
  if (list.some(other => other.id === item.id)) return list;
  return [...list.slice(0, index), item, ...list.slice(index)];
}

const PLAN_STORAGE_KEYS = Object.values(STORAGE_KEYS);

/** 'compare' has no tab of its own: the plan menu opens it in the tabs' place. */
type TabType = 'accumulation' | 'retirement' | 'summary' | 'risk' | 'methodology' | 'compare';

// Inner app component that uses the country context
const RETURN_SCENARIO_OPTIONS = (['conservative', 'expected', 'optimistic'] as const).map(id => ({
  id,
  label: RETURN_SCENARIO_LABELS[id],
}));

function AppContent() {
  // Country context
  const { country, config: countryConfig, guardSwitch } = useCountry();

  // Another tab importing, resetting or switching country reloads this one,
  // so it never writes an old copy of the plan over the new one.
  useReloadOnStorageChange(PLAN_STORAGE_KEYS);

  // Load profile first (needed for account normalization)
  const [storedProfile, setProfile] = useLocalStorage<Profile>(
    'retirement-planner-profile',
    DEFAULT_PROFILE
  );
  // Plans saved before Canada support have no country or region: take the
  // country from the context and that country's default region.
  const profile = useMemo(
    () => withProfileCountry(storedProfile, country, countryConfig),
    [storedProfile, country, countryConfig]
  );

  // The accounts as stored (and as saved to a plan file).
  const [accounts, setAccounts] = useLocalStorage<Account[]>(
    'retirement-planner-accounts',
    createDefaultAccounts()
  );

  const [assumptions, setAssumptions] = useLocalStorage<Assumptions>(
    'retirement-planner-assumptions',
    DEFAULT_ASSUMPTIONS
  );

  const [incomeStreams, setIncomeStreams] = useLocalStorage<IncomeStream[]>(
    'retirement-planner-income-streams',
    DEFAULT_INCOME_STREAMS
  );

  // The open plan as typed, and the library of named plans it belongs to.
  const working = useMemo<PlanData>(
    () => ({ country, profile: { ...profile, country }, accounts, incomeStreams, assumptions }),
    [country, profile, accounts, incomeStreams, assumptions]
  );
  const [library, setLibrary] = useState<PlanLibrary>(() => loadLibrary(working));
  const openPlan = library.plans.find(plan => plan.id === library.openId) ?? library.plans[0];
  const edited = useMemo(() => !samePlan(working, openPlan.saved), [working, openPlan.saved]);

  // Store the library the first time. Every later change is written by
  // applyPlans. A refusal shows up when the plan itself fails to save.
  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEYS.plans) === null) {
        localStorage.setItem(STORAGE_KEYS.plans, JSON.stringify(library));
      }
    } catch (error) {
      console.warn('Could not store the plans:', error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One-time migration of US plans from before income streams.
  useEffect(() => {
    const migrated = withoutLegacyBenefits(working);
    if (migrated === working) return;
    setIncomeStreams(migrated.incomeStreams);
    setProfile(migrated.profile);
  }, [working, setIncomeStreams, setProfile]);

  // Dark mode
  const theme = useTheme();

  // UI state (not persisted)
  // The results tab: the strip shows the live choice at once, and App renders
  // only the settled one, once the strip's underline has slid into place (see
  // settlingState). A results tab is heavy to build (charts, tables): built
  // mid-slide it froze the underline, and so did re-rendering App on every tap.
  const [tabState] = useState(() => createSettlingState<TabType>('summary', LENS_REST_MS));
  const visibleTab = useSettledValue(tabState);
  const [expandedSection, setExpandedSection] = useState<string | null>(() =>
    // On a phone the panel sits above the results, so it starts folded, unless
    // there is nothing yet to show results for.
    accounts.length > 0 && !window.matchMedia('(min-width: 64rem)').matches ? null : 'accounts'
  );
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ incoming: IncomingPlan[]; conflicts: string[] } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  // What the import dialogs keep showing while they animate closed.
  const shownImport = useRetained(pendingImport);
  const shownImportError = useRetained(importError);
  // A save the browser refused (see utils/storageWrite).
  const storageFailure = useStorageFailure();
  const shownStorageFailure = useRetained(storageFailure);
  const [undoNotice, setUndoNotice] = useState<UndoNotice | null>(null);
  const [nameRequest, setNameRequest] = useState<NameRequest | null>(null);
  const shownNameRequest = useRetained(nameRequest);
  // Changes when the open plan's numbers are swapped for others, so the
  // inputs panel starts afresh instead of keeping a form open on an account
  // the new plan may not have.
  const [inputsKey, setInputsKey] = useState(0);
  // Whether the account and income stream forms hold changes not yet in the plan.
  const drafts = useRef({ account: false, stream: false });
  const setAccountDraft = useCallback((has: boolean) => { drafts.current.account = has; }, []);
  const setStreamDraft = useCallback((has: boolean) => { drafts.current.stream = has; }, []);
  // What to go on with once the user agrees to lose an open form's changes.
  const [draftQuestion, setDraftQuestion] = useState<{ proceed: () => void } | null>(null);
  // The plans put in the compare view's columns.
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const dismissUndo = useCallback(() => setUndoNotice(null), []);
  const [isPrinting, setIsPrinting] = useState(false);
  const printGeneratedAt = useRef(new Date());

  // Return scenario: a view of the plan with every return shifted, not part
  // of the plan itself, so it isn't saved. Results and exports compute from
  // `shown`; the inputs panel edits the plan as entered.
  // Like the tab: the strip shows the live scenario, the results the settled one.
  const [scenarioState] = useState(() => createSettlingState<ReturnScenario>('expected', LENS_REST_MS));
  const shownScenario = useSettledValue(scenarioState);
  const shown = useMemo(
    () => resolvePlanInputs(accounts, profile, assumptions, countryConfig, shownScenario),
    [accounts, profile, assumptions, countryConfig, shownScenario]
  );

  const { accumulation, retirement, requiredPortfolio } = useRetirementCalc(shown.accounts, profile, shown.assumptions, countryConfig, incomeStreams);

  // Solved from the plan as entered, since each answer changes an input that
  // the derived accounts (default withdrawal ages) depend on.
  const plan = useMemo<PlanInputs>(
    () => ({ accounts, profile, assumptions, incomeStreams, country, countryConfig, scenario: shownScenario }),
    [accounts, profile, assumptions, incomeStreams, country, countryConfig, shownScenario]
  );
  const planFixes = useMemo(() => calculatePlanFixes(plan), [plan]);

  // The charts show today's dollars, like the Summary; the tables and
  // exports keep the engine's future dollars.
  const accumulationToday = useMemo(
    () => accumulationInTodaysDollars(accumulation, profile, shown.assumptions.inflationRate),
    [accumulation, profile, shown]
  );
  const retirementToday = useMemo(
    () => retirementInTodaysDollars(retirement, profile, shown.assumptions.inflationRate),
    [retirement, profile, shown]
  );

  const figures = useMemo(
    () => planFigures(profile, shown.assumptions, accumulation, retirement),
    [profile, shown, accumulation, retirement]
  );

  // What the unsaved changes did to the key figures. Starting numbers nobody
  // saved are nothing to measure against.
  const changes = useMemo(() => {
    if (!edited || openPlan.sample) return undefined;
    const before = evaluatePlan(openPlan.saved, shownScenario).figures;
    return figures && before ? describeChanges(figures, before) : undefined;
  }, [edited, openPlan, figures, shownScenario]);

  // Every version of this country's plans that can be compared: the open plan
  // first, then the one it was changed from.
  const compareOptions = useMemo<CompareOption[]>(() => {
    const versions = closeAll({ library, working }).filter(p => currentData(p).country === country);
    versions.sort((a, b) => Number(b.id === library.openId) - Number(a.id === library.openId));
    return versions.flatMap(p => {
      const now = { key: p.id, label: p.name, data: p.id === library.openId ? working : currentData(p) };
      if (!p.edits || p.sample) return [now];
      return [
        { ...now, label: `${p.name} (edited)` },
        { key: `${p.id}:saved`, label: `${p.name} (as saved)`, data: p.saved },
      ];
    });
  }, [library, working, country]);
  const otherCountryCount = library.plans.filter(
    p => p.id !== library.openId && currentData(p).country !== country
  ).length;

  // Risk simulations, in a worker. The Summary needs only the plan's own
  // chance; the other retirement ages wait until the Risk tab is first opened.
  const [riskOpened, setRiskOpened] = useState(false);
  if (visibleTab === 'risk' && !riskOpened) setRiskOpened(true);
  const riskPlan = useMemo(() => toRiskPlan(plan), [plan]);
  const testedSpending = useMemo(() => (accounts.length > 0 ? startingRiskSpending(plan) : 0), [accounts, plan]);
  const { risk, progress: riskProgress } = useRisk(riskPlan, riskOpened);

  // IRS limits are US-only; Canadian contribution room depends on earned
  // income and carry-forward room the planner doesn't track.
  const limitIssues = useMemo(
    () =>
      country === 'US'
        ? checkContributionLimits(shown.accounts, accumulation, assumptions.inflationRate, profile)
        : [],
    [country, shown.accounts, accumulation, assumptions.inflationRate, profile]
  );

  const handleAddAccount = (account: Account) => {
    setAccounts(prev => [...prev, account]);
  };

  const handleUpdateAccount = (updatedAccount: Account) => {
    setAccounts(prev =>
      prev.map(acc => (acc.id === updatedAccount.id ? updatedAccount : acc))
    );
  };

  // Deleting takes effect at once and offers an undo, rather than asking first.
  const handleDeleteAccount = (id: string) => {
    const index = accounts.findIndex(acc => acc.id === id);
    if (index === -1) return;
    const deleted = accounts[index];
    setAccounts(prev => prev.filter(acc => acc.id !== id));
    setUndoNotice({
      message: `${deleted.name} deleted`,
      undo: () => setAccounts(prev => restoreAt(prev, deleted, index)),
    });
  };

  const handleAddIncomeStream = (stream: IncomeStream) => {
    setIncomeStreams(prev => [...prev, stream]);
  };

  const handleUpdateIncomeStream = (updatedStream: IncomeStream) => {
    setIncomeStreams(prev =>
      prev.map(s => (s.id === updatedStream.id ? updatedStream : s))
    );
  };

  const handleDeleteIncomeStream = (id: string) => {
    const index = incomeStreams.findIndex(s => s.id === id);
    if (index === -1) return;
    const deleted = incomeStreams[index];
    setIncomeStreams(prev => prev.filter(s => s.id !== id));
    setUndoNotice({
      message: `${deleted.name} deleted`,
      undo: () => setIncomeStreams(prev => restoreAt(prev, deleted, index)),
    });
  };

  const toggleSection = (section: string) => {
    setExpandedSection(prev => (prev === section ? null : section));
  };

  // Below lg the panel sits above the results, so the section is also brought
  // into view, once it has started to open.
  const openAssumptions = useCallback(() => {
    setExpandedSection('assumptions');
    requestAnimationFrame(() => {
      const section = document.getElementById('assumptions-section');
      if (section) revealTop(section, 0.5);
    });
  }, []);

  const handleReset = useCallback(() => {
    setShowResetConfirm(true);
  }, []);

  const confirmReset = useCallback(() => {
    // Back to the CURRENT country's defaults (the hooks' own reset values
    // are the US defaults). Write storage directly and reload, as country
    // switching does, so every hook re-initializes from it.
    setShowResetConfirm(false);
    const plan = samplePlan(country, DEFAULT_ASSUMPTIONS, []);
    writePlanAndReload(
      openPlansEntries({ library: { version: 1, openId: plan.id, plans: [plan] }, working: plan.saved })
    );
  }, [country]);

  const cancelReset = useCallback(() => {
    setShowResetConfirm(false);
  }, []);

  // --- Named plans --------------------------------------------------------

  const openPlans: OpenPlans = { library, working };

  /**
   * Stores a change to the plans, then shows it. The write is all or nothing,
   * so a full storage can't leave one plan's numbers under another's name. A
   * plan for the other country is opened by reloading, so that the country
   * and every hook start from it.
   */
  const applyPlans = (next: OpenPlans, notice: UndoNotice | null = null): boolean => {
    const moved = !samePlan(next.working, working);
    if (next.working.country !== country) return writePlanAndReload(openPlansEntries(next));
    const result = writeStorageEntries(
      localStorage,
      moved ? openPlansEntries(next) : { [STORAGE_KEYS.plans]: JSON.stringify(next.library) }
    );
    if (!result.ok) {
      console.warn('Could not save the plans:', result.error);
      reportStorageFailure();
      return false;
    }
    setLibrary(next.library);
    if (moved) {
      setProfile(next.working.profile);
      setAccounts(next.working.accounts);
      setIncomeStreams(next.working.incomeStreams);
      setAssumptions(next.working.assumptions);
      setInputsKey(key => key + 1);
    }
    // Replaces any notice on show: undoing a deleted account after a switch
    // would put it in the wrong plan.
    setUndoNotice(notice);
    return true;
  };

  // An undo runs seconds later, against the plans as they are then.
  const latestPlans = useRef({ openPlans, applyPlans });
  useEffect(() => {
    latestPlans.current = { openPlans, applyPlans };
  });

  /** Runs `proceed`, asking first if an open form's changes would be lost. */
  const leavingForms = (proceed: () => void) => {
    if (drafts.current.account || drafts.current.stream) setDraftQuestion({ proceed });
    else proceed();
  };

  // A country switch opens another plan too, so it asks the same question.
  useEffect(() => guardSwitch(proceed => {
    if (drafts.current.account || drafts.current.stream) setDraftQuestion({ proceed });
    else proceed();
  }), [guardSwitch]);

  const isNameTaken = (name: string, exceptId?: string) => {
    const other = findByName(name, library.plans.filter(plan => plan.id !== exceptId));
    return other !== undefined && !(other.sample && !other.edits && other.id !== library.openId);
  };

  const askName = (request: Omit<NameRequest, 'id'>) => setNameRequest({ ...request, id: uuidv4() });

  const handleSwitchPlan = (id: string) => leavingForms(() => applyPlans(switchPlan(openPlans, id)));

  const handleSave = () => {
    if (openPlan.sample) {
      askName({
        title: 'Save plan',
        action: 'Save',
        initial: openPlan.name,
        exceptId: openPlan.id,
        onSubmit: name => {
          setNameRequest(null);
          applyPlans(savePlan(openPlans, name));
        },
      });
      return;
    }
    applyPlans(savePlan(openPlans), {
      message: `${openPlan.name} saved`,
      undo: () => {
        const { openPlans: now, applyPlans: apply } = latestPlans.current;
        apply({
          ...now,
          library: { ...now.library, plans: now.library.plans.map(p => (p.id === openPlan.id ? openPlan : p)) },
        });
      },
    });
  };

  const handleSaveAsNew = () =>
    askName({
      title: edited ? 'Save as new plan' : 'Duplicate plan',
      hint: edited ? `${openPlan.name} goes back to how it was last saved.` : undefined,
      action: edited ? 'Save' : 'Duplicate',
      initial: uniquePlanName(openPlan.name, library.plans),
      onSubmit: name => {
        setNameRequest(null);
        applyPlans(savePlanAsNew(openPlans, name, uuidv4()));
      },
    });

  const handleRename = () =>
    askName({
      title: 'Rename plan',
      action: 'Rename',
      initial: openPlan.name,
      exceptId: openPlan.id,
      onSubmit: name => {
        setNameRequest(null);
        applyPlans(renamePlan(openPlans, name));
      },
    });

  const handleRevert = () =>
    leavingForms(() => {
      const edits = working;
      applyPlans(revertPlan(openPlans), {
        message: `${openPlan.name} is back to how it was saved`,
        undo: () => {
          const { openPlans: now, applyPlans: apply } = latestPlans.current;
          apply({ ...now, working: edits });
        },
      });
    });

  const handleNewPlan = () =>
    leavingForms(() => applyPlans(addPlan(openPlans, samplePlan(country, DEFAULT_ASSUMPTIONS, closeAll(openPlans)), true)));

  const handleDeletePlan = () =>
    leavingForms(() => {
      const plans = closeAll(openPlans);
      const index = plans.findIndex(plan => plan.id === openPlan.id);
      const others = plans.filter(plan => plan.id !== openPlan.id);
      applyPlans(deletePlan(openPlans, openPlan.id, samplePlan(country, DEFAULT_ASSUMPTIONS, others)), {
        message: `${openPlan.name} deleted`,
        undo: () => {
          const { openPlans: now, applyPlans: apply } = latestPlans.current;
          apply(restorePlan(now, plans[index], index));
        },
      });
    });

  const planMenu = {
    plans: library.plans.map(plan => {
      const isOpen = plan.id === library.openId;
      const planCountry = isOpen ? country : currentData(plan).country;
      const changed = isOpen ? edited : plan.edits !== undefined;
      const notes = [
        ...(planCountry !== country ? [planCountry === 'CA' ? 'Canada' : 'United States'] : []),
        ...(changed ? [plan.sample ? 'Not saved' : 'Edited'] : []),
      ];
      return { id: plan.id, name: plan.name, note: notes.join(', ') || undefined };
    }),
    openId: library.openId,
    edited,
    neverSaved: Boolean(openPlan.sample),
    onSwitch: handleSwitchPlan,
    onSave: handleSave,
    onSaveAsNew: handleSaveAsNew,
    onRevert: handleRevert,
    onCompare: () => tabState.set('compare'),
    onNew: handleNewPlan,
    onRename: handleRename,
    onDelete: handleDeletePlan,
  };

  // --- Export / import ----------------------------------------------------

  const handleExportPlan = () => {
    const now = new Date();
    const scenario = buildScenario({ name: openPlan.name, ...working }, now);
    downloadJson(scenarioFilename(now, openPlan.name), JSON.stringify(scenario, null, 2));
  };

  const handleExportAll = () => {
    const now = new Date();
    // Not indented: with many plans the file must stay under the import limit.
    downloadJson(plansFilename(now), JSON.stringify(buildPlansFile(closeAll(openPlans), now)));
  };

  const finishImport = (incoming: IncomingPlan[], onConflict: 'replace' | 'keep') => {
    setPendingImport(null);
    const before = openPlans;
    const next = importPlans(openPlans, incoming, onConflict, uuidv4);
    const count = incoming.length;
    // As listed: a number may have been added to it.
    const name = next.library.plans.find(plan => plan.saved === incoming[0].saved)?.name ?? incoming[0].name;
    applyPlans(next, {
      message: count === 1 ? `${name} imported` : `${count} plans imported`,
      ...(onConflict === 'replace' && {
        undo: () => {
          const { openPlans: now, applyPlans: apply } = latestPlans.current;
          apply(undoImport(now, before, next));
        },
      }),
    });
  };

  const handleImportFile = async (file: File) => {
    const refuse = (error: string) => {
      setPendingImport(null);
      setImportError(error);
    };
    // Refuse a file too large to be a plan before reading it into memory.
    const sizeError = checkScenarioFileSize(file.size);
    if (sizeError) return refuse(sizeError);

    let text: string;
    try {
      text = await file.text();
    } catch {
      return refuse('That file could not be read.');
    }

    const result = parsePlanFile(text);
    if (!result.ok) return refuse(result.error);
    setImportError(null);
    // Plans saved before they had names go by the file's.
    const fileName = cleanPlanName(file.name.replace(/\.json$/i, '')) || DEFAULT_PLAN_NAME;
    const incoming = result.plans.map(({ name, saved, edits }) => ({
      name: name ?? fileName,
      saved: withoutLegacyBenefits(saved),
      ...(edits && { edits: withoutLegacyBenefits(edits) }),
    }));
    const { openPlans: now, finishImport: finish, leavingForms: leaving } = latestImport.current;
    const conflicts = importConflicts(now, incoming);
    if (conflicts.length > 0) setPendingImport({ incoming, conflicts });
    else leaving(() => finish(incoming, 'keep'));
  };

  // Reading the file takes a moment, in which the plan can change.
  const latestImport = useRef({ openPlans, finishImport, leavingForms });
  useEffect(() => {
    latestImport.current = { openPlans, finishImport, leavingForms };
  });

  const cancelImport = useCallback(() => {
    setPendingImport(null);
    setImportError(null);
  }, []);

  // --- Print report -------------------------------------------------------

  const handlePrintReport = useCallback(() => {
    printGeneratedAt.current = new Date();
    setIsPrinting(true);
  }, []);

  // Mount the report, let Recharts measure and draw it, then open the print
  // dialog. The report carries its own light palette (see `.print-report` in
  // index.css), so the page behind the dialog keeps its theme.
  useEffect(() => {
    if (!isPrinting) return;

    const timer = window.setTimeout(() => {
      try {
        window.print();
      } finally {
        setIsPrinting(false);
      }
    }, 400);

    return () => window.clearTimeout(timer);
  }, [isPrinting]);

  const exportActions = {
    onExportPlan: handleExportPlan,
    onExportAll: library.plans.length > 1 ? handleExportAll : undefined,
    onImportFile: handleImportFile,
    // The report is the results, and without accounts there are none.
    onPrintReport: accounts.length > 0 ? handlePrintReport : undefined,
  };

  const tabs: { id: TabType; label: string }[] = [
    { id: 'summary', label: 'Summary' },
    { id: 'accumulation', label: 'Accumulation' },
    { id: 'retirement', label: 'Retirement' },
    { id: 'risk', label: 'Risk' },
    { id: 'methodology', label: 'Methodology' },
  ];

  // A new tab starts from its top: where the last one was scrolled to means
  // nothing in it. The page stays put if the top of the results is in view.
  const resultsRef = useRef<HTMLDivElement>(null);
  const scrolledFor = useRef(visibleTab);
  useLayoutEffect(() => {
    if (scrolledFor.current === visibleTab) return;
    scrolledFor.current = visibleTab;
    if (resultsRef.current) revealTop(resultsRef.current, 0.5);
  }, [visibleTab]);

  // One-line readouts for the collapsed sidebar sections.
  const formatMoney = (value: number) =>
    new Intl.NumberFormat(country === 'CA' ? 'en-CA' : 'en-US', {
      style: 'currency',
      currency: country === 'CA' ? 'CAD' : 'USD',
      maximumFractionDigits: 0,
    }).format(value);
  const totalBalance = accounts.reduce((sum, acc) => sum + acc.balance, 0);
  // One stream reads as its amount; several start and stop at different
  // ages, so their sum may never be paid at once: count them instead.
  const incomeSummary =
    incomeStreams.length === 0
      ? 'None'
      : incomeStreams.length === 1
        ? `${formatMoney(incomeStreams[0].monthlyAmount)}/mo`
        : `${incomeStreams.length} streams`;

  const hasAccounts = accounts.length > 0;

  // The results of the tab on show, memoized on what they display, so that a
  // tap on the tab strip (which re-renders App) doesn't also re-render every
  // chart on the page while the underline is sliding: that froze it when
  // taps came quickly. They rebuild only when visibleTab or the results change.
  // Already retired: the balances are today's, with no years of growth to chart.
  const alreadyRetired = profile.retirementAge <= profile.currentAge;
  const compositionTitle = alreadyRetired ? 'Portfolio composition today' : 'Portfolio composition at retirement';
  const tabContent = useMemo(
    () => (
      <>
        {visibleTab === 'summary' && (
          <>
            <SummaryCards
              accounts={shown.accounts}
              profile={profile}
              assumptions={shown.assumptions}
              incomeStreams={incomeStreams}
              accumulationResult={accumulation}
              retirementResult={retirement}
              requiredPortfolio={requiredPortfolio}
              changes={changes}
              onCompare={() => tabState.set('compare')}
            />

            <RiskSummary
              risk={risk}
              profile={profile}
              assumptions={assumptions}
              spending={testedSpending}
              onOpen={() => tabState.set('risk')}
            />

            {planFixes && (
              <PlanFixes
                fixes={planFixes}
                profile={profile}
                assumptions={shown.assumptions}
                country={country}
                onOpenAssumptions={openAssumptions}
              />
            )}

            <Figure
              title={compositionTitle}
              caption={
                alreadyRetired
                  ? 'Balances today by tax treatment and by account.'
                  : `Balances at age ${profile.retirementAge} by tax treatment and by account, in today's dollars.`
              }
            >
              <ChartComposition accounts={shown.accounts} result={accumulationToday} />
            </Figure>
          </>
        )}

        {visibleTab === 'accumulation' && (
          <>
            {alreadyRetired ? (
              <Figure title="Account growth">
                <p className="text-body text-ink-2 max-w-[64ch]">
                  This plan is already retired (age {profile.currentAge}, retirement age {profile.retirementAge}), so
                  there are no working years left to project. The Retirement tab shows how the portfolio is spent
                  from here.
                </p>
              </Figure>
            ) : (
              <>
                <Figure
                  title="Account growth"
                  caption={`Projected balance of each account from age ${profile.currentAge} to ${profile.retirementAge}, in today's dollars.`}
                >
                  <ChartAccumulation accounts={shown.accounts} result={accumulationToday} />
                </Figure>

                <DataTableAccumulation
                  accounts={shown.accounts}
                  result={accumulation}
                  profile={profile}
                  assumptions={shown.assumptions}
                />
              </>
            )}

            <Figure title={compositionTitle}>
              <ChartComposition accounts={shown.accounts} result={accumulationToday} />
            </Figure>
          </>
        )}

        {visibleTab === 'retirement' && retirement.yearlyWithdrawals.length === 0 && (
          <AgesCallout profile={profile} />
        )}

        {visibleTab === 'retirement' && retirement.yearlyWithdrawals.length > 0 && (
          <>
            <Figure
              title="Portfolio drawdown"
              caption={`Remaining balance of each account from age ${Math.max(profile.retirementAge, profile.currentAge)} through ${profile.lifeExpectancy} at the end of each year, after that year's withdrawals and growth, in today's dollars.`}
            >
              <ChartDrawdown accounts={shown.accounts} result={retirementToday} />
            </Figure>

            <Figure
              title="Annual retirement income"
              caption="Gross income by source each year, with the tax paid and what remains after it, in today's dollars."
            >
              <ChartIncome result={retirementToday} incomeStreams={incomeStreams} />
            </Figure>

            <Figure
              title="Tax burden over time"
              caption="Tax paid each year of retirement, in today's dollars, and the effective rate on that year's income."
            >
              <ChartTax result={retirementToday} />
            </Figure>

            <DataTableWithdrawal
              accounts={shown.accounts}
              result={retirement}
              incomeStreams={incomeStreams}
              profile={profile}
              assumptions={shown.assumptions}
            />
          </>
        )}

        {visibleTab === 'risk' && (
          <RiskModeling
            risk={risk}
            progress={riskProgress}
            profile={profile}
            assumptions={assumptions}
            onAssumptionsChange={setAssumptions}
            spending={testedSpending}
            retirementReturn={shown.assumptions.retirementReturnRate}
            country={country}
          />
        )}

        {visibleTab === 'compare' && (
          <ComparePlans
            options={compareOptions}
            chosen={compareKeys}
            onChoose={setCompareKeys}
            scenario={shownScenario}
            country={country}
            countryConfig={countryConfig}
            otherCountryCount={otherCountryCount}
            onClose={() => tabState.set('summary')}
          />
        )}

        {visibleTab === 'methodology' && (
          <MethodologyPanel profile={profile} assumptions={shown.assumptions} />
        )}
      </>
    ),
    [visibleTab, shown, profile, alreadyRetired, compositionTitle, incomeStreams, accumulationToday, retirementToday, accumulation, retirement, requiredPortfolio, planFixes, openAssumptions, country, risk, riskProgress, assumptions, setAssumptions, testedSpending, tabState, shownScenario, changes, compareOptions, compareKeys, countryConfig, otherCountryCount]
  );

  return (
    <>
    <Layout
      themePreference={theme.preference}
      isDarkMode={theme.isDark}
      onThemeChange={theme.setPreference}
      onReset={handleReset}
      exportActions={exportActions}
      planMenu={planMenu}
      tabs={
        hasAccounts && (
          <SettlingSegmentedControl label="Results" options={tabs} state={tabState} />
        )
      }
    >
      {shownImport && (
        <Modal
          open={pendingImport !== null}
          title={shownImport.conflicts.length === 1 ? 'You already have this plan' : 'You already have some of these plans'}
          onClose={cancelImport}
          actions={
            <>
              <button onClick={cancelImport} className="btn btn-ghost">Cancel</button>
              <button onClick={() => leavingForms(() => finishImport(shownImport.incoming, 'replace'))} className="btn btn-ghost">
                Replace
              </button>
              <button onClick={() => leavingForms(() => finishImport(shownImport.incoming, 'keep'))} className="btn btn-primary">
                Keep both
              </button>
            </>
          }
        >
          {shownImport.conflicts.length === 1 ? (
            <p>
              There is already a plan named <span className="font-medium text-ink">{shownImport.conflicts[0]}</span>.
              Replacing it also replaces its unsaved changes. Keeping both adds a number to the imported one's name.
            </p>
          ) : (
            <>
              <p className="mb-2">These names are already in your list:</p>
              <ul className="list-disc pl-5 max-h-40 overflow-y-auto text-ink">
                {shownImport.conflicts.map((name, i) => <li key={i}>{name}</li>)}
              </ul>
              <p className="mt-2">
                Replacing them also replaces their unsaved changes. Keeping both adds a number to the imported
                ones' names.
              </p>
            </>
          )}
        </Modal>
      )}

      {shownNameRequest && (
        <PlanNameDialog
          key={shownNameRequest.id}
          request={shownNameRequest}
          open={nameRequest !== null}
          isTaken={name => isNameTaken(name, shownNameRequest.exceptId)}
          onClose={() => setNameRequest(null)}
        />
      )}

      <Modal
        open={draftQuestion !== null}
        title="Discard your changes?"
        onClose={() => setDraftQuestion(null)}
        actions={
          <>
            <button onClick={() => setDraftQuestion(null)} className="btn btn-ghost">Keep editing</button>
            <button
              onClick={() => {
                setDraftQuestion(null);
                draftQuestion?.proceed();
              }}
              className="btn btn-danger"
            >
              Discard changes
            </button>
          </>
        }
      >
        <p>A form in the inputs panel has changes you haven't added to the plan yet.</p>
      </Modal>

      <Modal
        open={importError !== null}
        title="Couldn't import that file"
        onClose={cancelImport}
        actions={<button onClick={cancelImport} className="btn btn-primary">OK</button>}
      >
        <p className="mb-2 text-ink">{shownImportError}</p>
        <p>Your plans haven't changed.</p>
      </Modal>

      <Modal
        open={showResetConfirm}
        title="Reset all data?"
        onClose={cancelReset}
        actions={
          <>
            <button onClick={cancelReset} className="btn btn-ghost">Cancel</button>
            <button onClick={confirmReset} className="btn btn-danger">Reset everything</button>
          </>
        }
      >
        <p>
          This deletes {library.plans.length === 1 ? 'your plan' : `all ${library.plans.length} of your plans`} and starts over
          with the default numbers. It can't be undone. To keep a copy, export first.
        </p>
      </Modal>

      <Modal
        open={storageFailure !== null}
        title="Couldn't save your plan"
        onClose={dismissStorageFailure}
        actions={<button onClick={dismissStorageFailure} className="btn btn-primary">OK</button>}
      >
        <p className="text-ink">{shownStorageFailure}</p>
      </Modal>

      <div className="grid grid-cols-1 lg:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)] gap-6 lg:gap-10 items-start">
        {/* Inputs: one glass panel floating over the page */}
        <aside key={inputsKey} className="inputs-panel glass rounded-[20px]" aria-label="Plan inputs">
          <div className="inputs-scroll rounded-[20px] p-1.5">
          <SidebarSection
            title="Investment accounts"
            summary={formatMoney(totalBalance)}
            isOpen={expandedSection === 'accounts'}
            onToggle={() => toggleSection('accounts')}
            keepMounted
          >
            <AccountList
              accounts={accounts}
              profile={profile}
              countryConfig={countryConfig}
              onAdd={handleAddAccount}
              onUpdate={handleUpdateAccount}
              onDelete={handleDeleteAccount}
              onDraftChange={setAccountDraft}
              firstYear={accumulation.yearlyBalances[0]}
              limitIssues={limitIssues}
            />
          </SidebarSection>

          <SidebarSection
            title="Personal profile"
            summary={`Age ${profile.currentAge}, retire at ${profile.retirementAge}`}
            isOpen={expandedSection === 'profile'}
            onToggle={() => toggleSection('profile')}
          >
            <ProfileForm profile={profile} onChange={setProfile} />
          </SidebarSection>

          <SidebarSection
            title="Income streams"
            summary={incomeSummary}
            isOpen={expandedSection === 'incomeStreams'}
            onToggle={() => toggleSection('incomeStreams')}
            keepMounted
          >
            <IncomeStreamList
              incomeStreams={incomeStreams}
              onAdd={handleAddIncomeStream}
              onUpdate={handleUpdateIncomeStream}
              onDelete={handleDeleteIncomeStream}
              onDraftChange={setStreamDraft}
            />
          </SidebarSection>

          <SidebarSection
            id="assumptions-section"
            title="Economic assumptions"
            summary={`${(assumptions.inflationRate * 100).toFixed(1)}% inflation`}
            isOpen={expandedSection === 'assumptions'}
            onToggle={() => toggleSection('assumptions')}
          >
            <AssumptionsForm
              assumptions={assumptions}
              onChange={setAssumptions}
              retirementAge={profile.retirementAge}
              currentSpendingToday={figures?.afterTaxSpending ?? 0}
            />
          </SidebarSection>
          </div>
        </aside>

        {/* Results, read directly on the page */}
        <div
          ref={resultsRef}
          className="min-w-0 space-y-12"
          role={hasAccounts ? 'tabpanel' : undefined}
          aria-label={hasAccounts ? tabs.find(t => t.id === visibleTab)?.label ?? 'Compare plans' : undefined}
        >
          {!hasAccounts && visibleTab !== 'compare' ? (
            <div className="py-16 text-center">
              <h3 className="type-title text-ink mb-2">Add your first account</h3>
              <p className="text-body text-ink-2 max-w-sm mx-auto mb-5">
                Projections, withdrawals, and taxes appear here once you add an investment account.
              </p>
              <button onClick={() => setExpandedSection('accounts')} className="btn btn-primary">
                Open accounts
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-8! no-print">
                <span className="type-label">Returns</span>
                <SettlingSegmentedControl
                  options={RETURN_SCENARIO_OPTIONS}
                  state={scenarioState}
                  label="Investment return scenario"
                  size="sm"
                />
                {/* Set apart, so it doesn't read as another option. */}
                <span className="text-caption text-ink-2 sm:ml-4" aria-live="polite">
                  <LiveValue state={scenarioState}>
                    {scenario => describeAdjustment(returnAdjustment(assumptions, scenario))}
                  </LiveValue>
                </span>
              </div>

              {/* Keyed by tab, so a new tab mounts with the rise-in. While a
                  newly tapped tab waits for the underline (see visibleTab), the
                  old one dims, so the change reads as one motion instead of
                  the old tab sitting still and then popping. */}
              <TabPanelFrame key={visibleTab} state={tabState} shown={visibleTab}>
                {tabContent}
              </TabPanelFrame>
            </>
          )}
        </div>
      </div>
    </Layout>

    <UndoToast notice={undoNotice} onDismiss={dismissUndo} />

    {isPrinting && accounts.length > 0 && (
      <PrintReport
        accounts={shown.accounts}
        profile={profile}
        assumptions={shown.assumptions}
        incomeStreams={incomeStreams}
        accumulation={accumulation}
        retirement={retirement}
        requiredPortfolio={requiredPortfolio}
        planFixes={planFixes}
        country={country}
        planName={openPlan.name}
        generatedAt={printGeneratedAt.current}
      />
    )}
    </>
  );
}

// Wrapper component that provides the CountryProvider with reset callback
function App() {
  const handleCountryChange = useCallback((newCountry: CountryCode) => {
    // Open a new plan with the country's default accounts, profile and income
    // streams (assumptions carry over), then reload to reinitialize. The
    // other plans stay in the library.
    const stored = readOpenPlans();
    const plan = samplePlan(newCountry, stored?.working.assumptions ?? DEFAULT_ASSUMPTIONS, stored ? closeAll(stored) : []);
    writePlanAndReload(
      openPlansEntries(
        stored
          ? addPlan(stored, plan, true)
          : { library: { version: 1, openId: plan.id, plans: [plan] }, working: plan.saved }
      )
    );
  }, []);

  return (
    <CountryProvider initialCountry="US" onCountryChange={handleCountryChange}>
      <AppContent />
    </CountryProvider>
  );
}

export default App;
