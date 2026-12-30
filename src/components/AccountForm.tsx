import { useEffect, useId, useState } from 'react';
import { Collapse } from './Collapse';
import {
  Account,
  AccountType,
  ContributionMode,
  EmployerContribution,
  HsaCoverage,
  Profile,
  getAccountTypeLabel,
  is401k,
  getTaxTreatment,
} from '../types';
import { NumberInput } from './NumberInput';
import { focusFirstInvalid } from '../utils/focusInvalid';
import { EmployerContributionFields } from './EmployerContributionFields';
import { formatCurrency } from '../utils/format';
import { DEFAULT_SALARY_GROWTH } from '../utils/constants';
import { effectiveRetirementAge } from '../utils/projections';
import { isCouplePlan, isSpouseAccount } from '../utils/couple';
import {
  acceptsEmployerContributions,
  convertLegacyMatch,
  normalizeTiers,
} from '../utils/employerContributions';
import { describeLimits } from '../countries/usa/contributionLimits';
import { Tooltip } from './Tooltip';
import { v4 as uuidv4 } from 'uuid';
import { useCountry } from '../contexts/CountryContext';
import {
  birthYearFromAge,
  chosenWithdrawalRules,
  getDefaultWithdrawalAge,
  getMaxWithdrawalAge,
  owesMinimumEveryYear,
} from '../utils/withdrawalDefaults';

interface AccountFormProps {
  account?: Account;
  profile: Profile;
  onSave: (account: Account) => void;
  onCancel: () => void;
  /** Told when the form starts or stops differing from what it opened with. */
  onDirtyChange?: (dirty: boolean) => void;
}

const CONTRIBUTION_MODES: { id: ContributionMode; label: string }[] = [
  { id: 'amount', label: '$ per year' },
  { id: 'salaryPercent', label: '% of pay' },
];

const EMPTY_EMPLOYER: EmployerContribution = { flatPercent: 0, matchTiers: [] };

/** Round to the nearest half percent, the precision people quote pay in. */
const roundPercent = (value: number) => Math.round(value * 200) / 200;

const defaultAccount: Omit<Account, 'id'> = {
  name: '',
  type: 'traditional_401k',
  balance: 0,
  annualContribution: 0,
  contributionGrowthRate: 0.03,
  returnRate: 0.07,
};


export function AccountForm({ account, profile, onSave, onCancel, onDirtyChange }: AccountFormProps) {
  const { config: countryConfig, country } = useCountry();
  const currency = country === 'CA' ? 'CAD' : 'USD';
  // A workplace account can carry its own salary (a spouse's, a second
  // job's); otherwise it uses the profile's.
  const initialSalary =
    account && acceptsEmployerContributions(account) && (account.salary ?? 0) > 0
      ? account.salary ?? 0
      : profile.salary ?? 0;

  // An account saved with the older match ("50% of my contribution, up to
  // $3,000") is shown as the equivalent salary-based formula once a salary is
  // entered, and saved in that form.
  const [convertedLegacy] = useState(
    () =>
      initialSalary > 0 &&
      !!account &&
      !account.employer &&
      convertLegacyMatch(account, initialSalary) !== undefined
  );

  // Initialize form data from account prop (component is re-mounted with key when account changes)
  const [formData, setFormData] = useState<Omit<Account, 'id'>>(() => {
    if (account) {
      const { id: _id, ...rest } = account;
      void _id; // Explicitly mark as intentionally unused
      if (initialSalary > 0 && !rest.employer) {
        return { ...rest, employer: convertLegacyMatch(rest, initialSalary) ?? EMPTY_EMPLOYER };
      }
      return rest;
    }
    // Use first account type from country config as default
    const defaultType = countryConfig.accountTypes[0]?.type || 'traditional_401k';
    return { ...defaultAccount, type: defaultType as AccountType };
  });

  const [initialData] = useState(formData);
  // A choice put back to what leaving it unset means is no change.
  const text = (data: typeof formData) =>
    JSON.stringify({
      ...data,
      spouse: data.spouse || undefined,
      employerContributionsRoth: data.employerContributionsRoth || undefined,
    });
  const dirty = text(formData) !== text(initialData);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // The form stays open while its section is closed, so a salary can be
  // entered under Personal profile meanwhile. The older match then turns into
  // the equivalent salary-based formula, as it does when the form opens.
  const [seenProfileSalary, setSeenProfileSalary] = useState(profile.salary ?? 0);
  if ((profile.salary ?? 0) !== seenProfileSalary) {
    setSeenProfileSalary(profile.salary ?? 0);
    const hadSalary = seenProfileSalary > 0 || (formData.salary ?? 0) > 0;
    if (!hadSalary && (profile.salary ?? 0) > 0 && !formData.employer) {
      setFormData(prev => ({
        ...prev,
        employer: convertLegacyMatch(prev, profile.salary ?? 0) ?? EMPTY_EMPLOYER,
      }));
    }
  }

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [advancedOpen, setAdvancedOpen] = useState(
    () => !!account && account.contributionEndAge !== undefined
  );
  const formId = useId();
  const advancedId = `${formId}-advanced`;

  // Workplace plans (401k, employer RRSP) take employer money and can be set
  // as a share of pay.
  const workplace = acceptsEmployerContributions(formData);
  const ownSalary = workplace ? formData.salary ?? 0 : 0;
  const profileSalary = profile.salary ?? 0;
  const salary = ownSalary > 0 ? ownSalary : profileSalary;
  const hasSalary = salary > 0;
  // A spouse's account (US) reads as theirs throughout the form: their
  // contribution, pay and employer. Ages stay yours, the plan's timeline.
  // Whose account is asked of couples (US: married filing jointly; Canada:
  // taxed as a couple), near the top, so the rest of the form reads right.
  // In Canada it only changes the wording: no contribution room is checked
  // there. A flag left from when the plan was a couple's is kept on save but
  // ignored, here as everywhere else, until the plan is a couple's again.
  const couple = isCouplePlan(profile, country);
  const spouse = isSpouseAccount(formData, couple);
  const showOwner = couple;

  // The account's own salary sits under its contribution, behind a link
  // until it is used. A spouse's workplace account always shows it: the
  // salary in Personal profile is yours, not theirs.
  const [ownPayOpen, setOwnPayOpen] = useState(() => ownSalary > 0);
  const ownPayShown = workplace && (ownPayOpen || spouse);

  const penaltyInfo = countryConfig.getPenaltyInfo(formData.type);

  // The engine starts retirement today when the retirement age has passed.
  const retireAge = effectiveRetirementAge(profile);
  const alreadyRetired = profile.retirementAge <= profile.currentAge;

  // Calculate min/max withdrawal ages
  const minWithdrawalAge = profile.currentAge;
  const birthYear = birthYearFromAge(profile.currentAge);
  const maxWithdrawalAge = getMaxWithdrawalAge(
    { ...formData, id: account?.id || '' },
    profile.lifeExpectancy,
    countryConfig,
    birthYear,
    retireAge
  );
  // A RRIF or LIF owes a minimum every year, so its withdrawals start by
  // retirement: that, not the first-minimum age, is its latest start age.
  const minimumEveryYear = owesMinimumEveryYear({ ...formData, id: account?.id || '' }, countryConfig, birthYear);
  const typeLabel = getAccountTypeLabel(formData.type);
  const maxAgeReason = minimumEveryYear
    ? alreadyRetired
      ? `a ${typeLabel} owes a minimum withdrawal every year, so withdrawals start now`
      : `a ${typeLabel} owes a minimum withdrawal every year, so withdrawals start when you retire at ${maxWithdrawalAge}`
    : `${country === 'CA' ? 'RRIF minimum withdrawals' : 'required minimum distributions'} from a ${typeLabel} start at ${maxWithdrawalAge}`;

  // The default start age for the type as it stands, which follows the
  // retirement age. Only an age that differs from it is saved.
  const defaultWithdrawalAge = getDefaultWithdrawalAge(
    { ...formData, id: account?.id || '' },
    retireAge,
    countryConfig,
    birthYear
  );
  const currentWithdrawalAge = formData.withdrawalRules?.startAge ?? defaultWithdrawalAge;

  // The age field clamps what is typed, but changing the account type (or
  // the profile's ages) can leave a chosen age out of range, so it is checked
  // against the current bounds whenever the form renders, and on submit.
  const chosenWithdrawalAge = formData.withdrawalRules?.startAge;
  const withdrawalAgeError =
    chosenWithdrawalAge === undefined
      ? undefined
      : chosenWithdrawalAge > maxWithdrawalAge && maxWithdrawalAge < profile.lifeExpectancy
        ? `Must be ${maxWithdrawalAge} or earlier: ${maxAgeReason}.`
        : chosenWithdrawalAge > maxWithdrawalAge
          ? `Must be ${maxWithdrawalAge} or earlier, your life expectancy.`
          : chosenWithdrawalAge < minWithdrawalAge
            ? `Must be ${minWithdrawalAge} or later, your current age.`
            : undefined;

  // Derive warning state instead of storing in state
  // 59.5 reads as "59½", as the IRS writes it.
  const penaltyAgeText = Number.isInteger(penaltyInfo.penaltyAge)
    ? String(penaltyInfo.penaltyAge)
    : `${Math.floor(penaltyInfo.penaltyAge)}½`;
  const showPenaltyWarning = penaltyInfo.appliesToAccountType && currentWithdrawalAge < penaltyInfo.penaltyAge;

  const handleChange = (field: keyof Omit<Account, 'id'>, value: string | number) => {
    setFormData(prev => ({
      ...prev,
      [field]: value,
    }));
    // Clear error when field is modified
    if (errors[field]) {
      setErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
  };

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.name.trim()) {
      newErrors.name = 'Account name is required';
    }

    if (formData.balance < 0) {
      newErrors.balance = 'Balance cannot be negative';
    }

    if (formData.annualContribution < 0) {
      newErrors.annualContribution = 'Contribution cannot be negative';
    }

    if (formData.employer && hasSalary) {
      const bounds = normalizeTiers(formData.employer.matchTiers).map(t => t.upToPercent);
      if (new Set(bounds).size !== bounds.length) {
        newErrors.employer = 'Two match tiers end at the same share of pay';
      }
    }

    if (formData.costBasis !== undefined) {
      if (formData.costBasis < 0) {
        newErrors.costBasis = 'Cost basis cannot be negative';
      } else if (formData.costBasis > formData.balance) {
        newErrors.costBasis = 'Cost basis cannot exceed the current balance';
      }
    }

    if (
      formData.contributionEndAge !== undefined &&
      formData.contributionEndAge <= profile.currentAge
    ) {
      newErrors.contributionEndAge = `Must be after your current age (${profile.currentAge}).`;
    }

    setErrors(newErrors);
    if (newErrors.contributionEndAge) setAdvancedOpen(true);
    return Object.keys(newErrors).length === 0 && !withdrawalAgeError;
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!validate()) {
      focusFirstInvalid(e.currentTarget);
      return;
    }

    // Drop fields that don't apply to the account type it ended up as.
    const {
      costBasis,
      employer,
      employerMatchPercent,
      employerMatchLimit,
      contributionMode,
      contributionPercent,
      hsaCoverage,
      employerContributionsRoth,
      salary: accountSalary,
      salaryGrowthRate: accountRaise,
      contributionEndAge,
      spouse,
      withdrawalRules,
      ...rest
    } = formData;
    const saved: Omit<Account, 'id'> = { ...rest };
    // An age equal to the default isn't a choice: leaving it unset lets it
    // follow the retirement age.
    const chosenRules = chosenWithdrawalRules(withdrawalRules?.startAge, defaultWithdrawalAge);
    if (chosenRules) saved.withdrawalRules = chosenRules;
    if (spouse) saved.spouse = true;
    if (contributionEndAge !== undefined) saved.contributionEndAge = contributionEndAge;
    if (workplace && accountSalary !== undefined && accountSalary > 0) {
      saved.salary = accountSalary;
      if (accountRaise !== undefined) saved.salaryGrowthRate = accountRaise;
    }
    if (getTaxTreatment(formData.type) === 'taxable' && costBasis !== undefined) {
      saved.costBasis = costBasis;
    }
    if (formData.type === 'hsa' && hsaCoverage) {
      saved.hsaCoverage = hsaCoverage;
    }
    if (formData.type === 'roth_401k' && employerContributionsRoth) {
      saved.employerContributionsRoth = true;
    }
    if (workplace) {
      if (contributionMode === 'salaryPercent') {
        saved.contributionMode = contributionMode;
        saved.contributionPercent = contributionPercent ?? 0;
      }
      if (hasSalary) {
        // The salary-based formula replaces the older match fields.
        const tiers = normalizeTiers(employer?.matchTiers ?? []);
        if (employer && (employer.flatPercent > 0 || tiers.length > 0)) {
          saved.employer = { ...employer, matchTiers: tiers };
        }
      } else {
        // No salary: keep the older match, and any formula entered earlier.
        if (employer) saved.employer = employer;
        if (employerMatchPercent) saved.employerMatchPercent = employerMatchPercent;
        if (employerMatchLimit) saved.employerMatchLimit = employerMatchLimit;
      }
    }

    onSave({
      id: account?.id || uuidv4(),
      ...saved,
    });
  };

  // Get account types from country config
  const accountTypes: AccountType[] = countryConfig.accountTypes.map(
    (config) => config.type as AccountType
  );

  const percentMode = workplace && hasSalary && formData.contributionMode === 'salaryPercent';
  const thisYearContribution = percentMode
    ? (formData.contributionPercent ?? 0) * salary
    : formData.annualContribution;
  const employeePercent = hasSalary ? thisYearContribution / salary : 0;
  const limitHint = country === 'US' ? describeLimits(formData.type, formData.hsaCoverage, spouse ? 'spouse' : 'self') : null;

  // Entering the first salary this account can use turns the older match
  // into the equivalent salary-based formula, as opening the form does.
  const setAccountSalary = (value: number) => {
    setFormData(prev => {
      const next = { ...prev, salary: value > 0 ? value : undefined };
      const hadSalary = (prev.salary ?? 0) > 0 || (profile.salary ?? 0) > 0;
      if (!hadSalary && value > 0 && !prev.employer) {
        next.employer = convertLegacyMatch(prev, value) ?? EMPTY_EMPLOYER;
      }
      return next;
    });
  };

  const setContributionEndAge = (value: number | undefined) => {
    setFormData(prev => ({ ...prev, contributionEndAge: value }));
    if (errors.contributionEndAge) {
      setErrors(({ contributionEndAge: _removed, ...rest }) => {
        void _removed;
        return rest;
      });
    }
  };

  const setContributionMode = (mode: ContributionMode) => {
    setFormData(prev => {
      if (mode === 'salaryPercent') {
        return {
          ...prev,
          contributionMode: mode,
          contributionPercent:
            prev.contributionPercent ?? roundPercent(prev.annualContribution / salary),
        };
      }
      return {
        ...prev,
        contributionMode: mode,
        annualContribution:
          prev.contributionMode === 'salaryPercent'
            ? Math.round((prev.contributionPercent ?? 0) * salary)
            : prev.annualContribution,
      };
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
      <div>
        <label className="field-label" htmlFor={`${formId}-account-name`}>
          Account name
        </label>
        <input
          id={`${formId}-account-name`}
          type="text"
          value={formData.name}
          onChange={(e) => handleChange('name', e.target.value)}
          placeholder={spouse ? (country === 'CA' ? 'Spouse’s RRSP' : 'Spouse’s 401(k)') : country === 'CA' ? 'Group RRSP at work' : 'Company 401(k)'}
          aria-invalid={errors.name ? true : undefined}
          className="field"
        />
        {errors.name && <p className="field-error" role="alert">{errors.name}</p>}
      </div>

      <div>
        <label className="field-label" htmlFor={`${formId}-account-type`}>
          Account type
        </label>
        <select
          id={`${formId}-account-type`}
          value={formData.type}
          onChange={(e) => handleChange('type', e.target.value as AccountType)}
          className="field"
        >
          {accountTypes.map(type => (
            <option key={type} value={type}>
              {getAccountTypeLabel(type)}
            </option>
          ))}
        </select>
      </div>

      {showOwner && (
        <div>
          <label className="field-label" htmlFor="account-owner">
            Whose account
          </label>
          <select
            id="account-owner"
            value={spouse ? 'spouse' : 'self'}
            onChange={(e) =>
              setFormData(prev => ({ ...prev, spouse: e.target.value === 'spouse' }))
            }
            className="field"
          >
            <option value="self">Yours</option>
            <option value="spouse">Your spouse’s</option>
          </select>
          <p className="field-hint">
            {country === 'CA'
              ? spouse
                ? 'Whose contributions, pay and employer this account takes. Ages in this form are still yours: the plan runs on one timeline, in your age.'
                : 'Whose contributions, pay and employer this account takes. For a spousal RRSP you pay into, choose Yours.'
              : spouse
                ? 'Checked against your spouse’s own IRS limits. Ages in this form are still yours: the plan runs on one timeline, in your age.'
                : 'IRS limits are per person, so your spouse’s accounts are checked against their own.'}
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 items-end">
        <div>
          <label className="field-label" htmlFor={`${formId}-current-balance`}>
            Current balance ($)
          </label>
          <NumberInput
            id={`${formId}-current-balance`}
            value={formData.balance}
            onChange={(val) => handleChange('balance', val)}
            min={0}
            defaultValue={0}
            invalid={!!errors.balance}
            className="field"
          />
          {errors.balance && <p className="field-error" role="alert">{errors.balance}</p>}
        </div>

        {getTaxTreatment(formData.type) === 'taxable' && (
          <div>
            <label className="field-label" htmlFor={`${formId}-cost-basis`}>
              Cost basis ($)
              <Tooltip text="The amount originally invested (contributions, not growth). Used to compute the taxable gains portion of withdrawals. Leave equal to the balance if there are no unrealized gains; future contributions are added to it automatically." />
            </label>
            <NumberInput
              id={`${formId}-cost-basis`}
              value={formData.costBasis ?? formData.balance}
              onChange={(val) => handleChange('costBasis', val)}
              min={0}
              defaultValue={formData.balance}
              invalid={!!errors.costBasis}
            className="field"
            />
            {errors.costBasis && <p className="field-error" role="alert">{errors.costBasis}</p>}
          </div>
        )}

        {formData.type === 'hsa' && country === 'US' && (
          <div>
            <label className="field-label" htmlFor={`${formId}-hsa-coverage`}>
              HSA coverage
              <Tooltip text={spouse
                ? 'Your spouse’s health plan coverage sets the HSA limit: self-only or family. On family coverage, your HSAs share one family limit.'
                : 'Your health plan’s coverage sets the HSA limit: self-only or family.'} />
            </label>
            <select
              id={`${formId}-hsa-coverage`}
              value={formData.hsaCoverage ?? 'self'}
              onChange={(e) => handleChange('hsaCoverage', e.target.value as HsaCoverage)}
              className="field"
            >
              <option value="self">Self-only</option>
              <option value="family">Family</option>
            </select>
          </div>
        )}
      </div>

      <div>
        <label className="field-label" htmlFor="account-contribution">
          {spouse ? 'Your spouse’s contribution' : 'Your contribution'}
        </label>
        {/* The unit changes the plan, so it is a field (a select), not a
            segmented control, which the design system keeps for views. */}
        <div className={workplace && hasSalary ? 'grid grid-cols-[minmax(0,1fr)_auto] gap-2' : undefined}>
        {percentMode ? (
          <NumberInput
            id="account-contribution"
            value={formData.contributionPercent ?? 0}
            onChange={(val) => handleChange('contributionPercent', val)}
            min={0}
            max={100}
            isPercentage
            decimals={1}
            defaultValue={0}
            className="field"
          />
        ) : (
          <NumberInput
            id="account-contribution"
            value={formData.annualContribution}
            onChange={(val) => handleChange('annualContribution', val)}
            min={0}
            defaultValue={0}
            invalid={!!errors.annualContribution}
            className="field"
          />
        )}
        {workplace && hasSalary && (
          <select
            value={percentMode ? 'salaryPercent' : 'amount'}
            onChange={(e) => setContributionMode(e.target.value as ContributionMode)}
            aria-label="Contribution entered as"
            className="field w-auto"
          >
            {CONTRIBUTION_MODES.map(mode => (
              <option key={mode.id} value={mode.id}>{mode.label}</option>
            ))}
          </select>
        )}
        </div>
        {errors.annualContribution && (
          <p className="field-error" role="alert">{errors.annualContribution}</p>
        )}
        {percentMode && (
          <p className="field-hint num">
            {formatCurrency(thisYearContribution, currency)} this year; rises with {ownSalary > 0 ? (spouse ? 'their raises' : 'this account’s raise') : 'your raises'}.
          </p>
        )}
        {limitHint && <p className="field-hint">{limitHint}</p>}
        {workplace && !ownPayShown && (
          <button
            type="button"
            onClick={() => {
              setOwnPayOpen(true);
              // The field is inert until the collapse opens on this render.
              requestAnimationFrame(() => document.getElementById(`${formId}-salary`)?.focus());
            }}
            aria-expanded={false}
            aria-controls={`${formId}-own-pay`}
            className="btn btn-ghost mt-1 -ml-2"
          >
            {profileSalary > 0 ? 'Use a different salary for this account' : 'Set a salary for this account'}
          </button>
        )}
      </div>

      <Collapse open={ownPayShown} id={`${formId}-own-pay`} className="mb-0!">
        <div className="mb-3.5">
          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="field-label" htmlFor={`${formId}-salary`}>
                {/* For a spouse the hint below says what the field is, and the
                    longer label leaves no room for a tooltip in a half column. */}
                {spouse ? (
                  'Spouse’s pay ($/yr)'
                ) : (
                  <>
                    Own salary ($/yr)
                    <Tooltip text="The gross pay this account’s share-of-pay contribution and employer contributions are based on, when it is not the salary in Personal profile, such as a second job’s." />
                  </>
                )}
              </label>
              <NumberInput
                id={`${formId}-salary`}
                value={formData.salary ?? 0}
                onChange={setAccountSalary}
                min={0}
                defaultValue={0}
                className="field"
              />
            </div>
            {ownSalary > 0 && (
              <div>
                <label className="field-label" htmlFor={`${formId}-raise`}>
                  Raise per year (%)
                </label>
                <NumberInput
                  id={`${formId}-raise`}
                  value={formData.salaryGrowthRate ?? profile.salaryGrowthRate ?? DEFAULT_SALARY_GROWTH}
                  onChange={(val) => handleChange('salaryGrowthRate', val)}
                  min={0}
                  max={20}
                  isPercentage
                  decimals={1}
                  defaultValue={profile.salaryGrowthRate ?? DEFAULT_SALARY_GROWTH}
                  className="field"
                />
              </div>
            )}
          </div>
          <p className="field-hint">
            {spouse
              ? ownSalary > 0
                ? 'Your spouse’s gross pay. Their contribution and their employer’s money are based on it.'
                : profileSalary > 0
                  ? `Your spouse’s gross pay. Until you enter it, share-of-pay amounts use your salary from Personal profile (${formatCurrency(profileSalary, currency)}), not theirs.`
                  : 'Your spouse’s gross pay. Enter it to set their contribution and employer money as a share of pay.'
              : ownSalary > 0
                ? 'This account’s contributions and employer money use this salary.'
                : profileSalary > 0
                  ? `Leave at 0 to use your salary in Personal profile (${formatCurrency(profileSalary, currency)}).`
                  : 'Enter a salary to set contributions and employer money as a share of pay.'}
          </p>
        </div>
      </Collapse>

      <div className="grid grid-cols-2 gap-3 items-end">
        {!percentMode && (
          <div>
            <label className="field-label" htmlFor={`${formId}-contribution-growth`}>
              Contribution growth (%)
              <Tooltip text="Yearly increase in a dollar contribution. Share-of-pay contributions follow the raise instead." />
            </label>
            <NumberInput
              id={`${formId}-contribution-growth`}
              value={formData.contributionGrowthRate}
              onChange={(val) => handleChange('contributionGrowthRate', val)}
              min={0}
              max={20}
              isPercentage
              decimals={1}
              defaultValue={0.03}
              className="field"
            />
          </div>
        )}

        <div>
          <label className="field-label" htmlFor={`${formId}-expected-return`}>
            Expected return (%)
            <Tooltip text="Yearly return on this account until you retire. From retirement on, every account earns the Return in retirement set under Economic assumptions." />
          </label>
          <NumberInput
            id={`${formId}-expected-return`}
            value={formData.returnRate}
            onChange={(val) => handleChange('returnRate', val)}
            min={0}
            max={20}
            isPercentage
            decimals={1}
            defaultValue={0.07}
            className="field"
          />
        </div>
      </div>

      <Collapse open={workplace} className="mb-0!">
        <div className="border-t border-hair pt-3.5 mb-3.5">
          <h4 className="text-ui font-semibold text-ink mb-2.5">
            {spouse
              ? 'Your spouse’s employer contributions'
              : is401k(formData.type) ? '401(k) employer contributions' : 'Employer contributions'}
          </h4>
          {hasSalary ? (
            <>
              {convertedLegacy && (
                <p className="field-hint mt-0! mb-3">
                  Converted from the earlier match ({Math.round((account?.employerMatchPercent ?? 0) * 100)}% of contributions, up to {formatCurrency(account?.employerMatchLimit ?? 0, currency)}). Saving keeps it in this form.
                </p>
              )}
              <EmployerContributionFields
                employer={formData.employer ?? EMPTY_EMPLOYER}
                onChange={(employer) => {
                  setFormData(prev => ({ ...prev, employer }));
                  if (errors.employer) {
                    setErrors(({ employer: _removed, ...rest }) => {
                      void _removed;
                      return rest;
                    });
                  }
                }}
                salary={salary}
                employeePercent={employeePercent}
                currency={currency}
                spouse={spouse}
              />
              {errors.employer && <p className="field-error" role="alert">{errors.employer}</p>}
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="field-label" htmlFor={`${formId}-match-rate`}>
                    Match rate (%)
                    <Tooltip text="What share of each contribution the employer adds" />
                  </label>
                  <NumberInput
                    id={`${formId}-match-rate`}
                    value={formData.employerMatchPercent || 0}
                    onChange={(val) => handleChange('employerMatchPercent', val)}
                    min={0}
                    max={200}
                    isPercentage
                    decimals={0}
                    defaultValue={0}
                    className="field"
                  />
                </div>

                <div>
                  <label className="field-label" htmlFor={`${formId}-match-limit`}>
                    Match limit ($)
                    <Tooltip text="Maximum employer match a year, in fixed dollars (not indexed to inflation)" />
                  </label>
                  <NumberInput
                    id={`${formId}-match-limit`}
                    value={formData.employerMatchLimit || 0}
                    onChange={(val) => handleChange('employerMatchLimit', val)}
                    min={0}
                    defaultValue={0}
                    className="field"
                  />
                </div>
              </div>
              <p className="field-hint">
                {spouse
                  ? 'Enter your spouse’s pay above to set a flat employer contribution or a match based on a share of pay.'
                  : 'Enter your salary under Personal profile, or a salary for this account above, to set a flat employer contribution or a match based on a share of pay.'}
                {formData.employer && ' Your salary-based formula is kept, but has no effect without a salary.'}
              </p>
            </>
          )}
          {formData.type === 'roth_401k' && (
            <div className="mt-3">
              <label className="field-label" htmlFor="employer-tax-treatment">
                Employer money goes in as
                <Tooltip text="Most plans pay employer contributions pre-tax, into a separate traditional balance that is taxed when withdrawn, even when the contributions themselves are Roth. Some plans now offer Roth employer contributions instead." />
              </label>
              <select
                id="employer-tax-treatment"
                value={formData.employerContributionsRoth ? 'roth' : 'pretax'}
                onChange={(e) =>
                  setFormData(prev => ({ ...prev, employerContributionsRoth: e.target.value === 'roth' }))
                }
                className="field"
              >
                <option value="pretax">Pre-tax (most plans)</option>
                <option value="roth">Roth (if the plan offers it)</option>
              </select>
            </div>
          )}
        </div>
      </Collapse>

      {/* Withdrawals */}
      <div className="border-t border-hair pt-3.5">
        <h4 className="text-ui font-semibold text-ink mb-2.5">
          Withdrawals
        </h4>

        <div>
          <label className="field-label" htmlFor={`${formId}-start-withdrawals-at`}>
            Start withdrawals at age
            <Tooltip text={minimumEveryYear
              ? `${spouse ? 'Your age, not your spouse’s,' : 'Age'} when withdrawals from this account start. A ${typeLabel} owes a minimum withdrawal every year, so this cannot be later than ${alreadyRetired ? 'your current age' : 'your retirement age'}.`
              : spouse
                ? `Your age, not your spouse’s, when withdrawals from this account can start. Cannot be later than the ${country === 'CA' ? 'RRIF' : 'RMD'} age, which also follows your age.`
                : `Age when you plan to start withdrawing from this account. Cannot be later than the ${country === 'CA' ? 'RRIF minimum' : 'RMD'} age, if the account has one.`} />
          </label>
          <NumberInput
            id={`${formId}-start-withdrawals-at`}
            value={currentWithdrawalAge}
            onChange={(val) => {
              setFormData(prev => ({
                ...prev,
                withdrawalRules: chosenWithdrawalRules(val, defaultWithdrawalAge),
              }));
            }}
            min={minWithdrawalAge}
            max={maxWithdrawalAge}
            defaultValue={currentWithdrawalAge}
            invalid={!!withdrawalAgeError}
            className="field"
          />
          {withdrawalAgeError && <p className="field-error" role="alert">{withdrawalAgeError}</p>}
          <Collapse open={showPenaltyWarning}>
            <p className="field-hint text-warn">
              {spouse
                ? `Withdrawing before you are ${penaltyAgeText} incurs a ${(penaltyInfo.penaltyRate * 100).toFixed(0)}% penalty. The plan times it by your age, not your spouse’s.`
                : `Withdrawing before age ${penaltyAgeText} incurs a ${(penaltyInfo.penaltyRate * 100).toFixed(0)}% penalty`}
            </p>
          </Collapse>
          {spouse && (
            <p className="field-hint">
              Your spouse’s accounts pay for the household’s spending alongside yours, drawn in the same tax-smart
              order. Ages here are yours: the plan has one timeline, so{' '}
              {country === 'CA' ? 'RRIF minimums' : 'the penalty and RMDs'} for this account follow your age, not your
              spouse’s.
            </p>
          )}
          <p className="field-hint">
            Default: {defaultWithdrawalAge}
            {maxWithdrawalAge < profile.lifeExpectancy &&
              (minimumEveryYear
                ? ` (Max: ${maxWithdrawalAge}, ${alreadyRetired ? 'your current age' : 'your retirement age'}: a minimum is due every year)`
                : ` (Max: ${maxWithdrawalAge} due to ${country === 'CA' ? 'RRIF minimums' : 'RMD'})`)}
          </p>
        </div>
      </div>

      <div className="border-t border-hair pt-2">
        <button
          type="button"
          onClick={() => setAdvancedOpen(open => !open)}
          aria-expanded={advancedOpen}
          aria-controls={advancedId}
          className="w-full flex items-center justify-between gap-3 -mx-2 px-2 py-1.5 rounded-lg text-left hover:bg-hover transition-colors box-content"
        >
          <span className="text-ui font-semibold text-ink">Advanced</span>
          <svg
            className={`w-3.5 h-3.5 shrink-0 text-ink-3 transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        <Collapse open={advancedOpen} id={advancedId}>
          <div className="space-y-3.5 pt-2">

            <div>
              <label className="field-label" htmlFor="account-end-age">
                Stop contributing at age
              </label>
              <NumberInput
                id="account-end-age"
                value={formData.contributionEndAge}
                onChange={(value) => setContributionEndAge(value)}
                onClear={() => setContributionEndAge(undefined)}
                max={120}
                placeholder={String(retireAge)}
                invalid={!!errors.contributionEndAge}
                className="field"
              />
              {errors.contributionEndAge && (
                <p className="field-error" role="alert">{errors.contributionEndAge}</p>
              )}
              <p className="field-hint">
                {alreadyRetired
                  ? 'You’re already retired, so the plan has no contributions to stop.'
                  : formData.contributionEndAge !== undefined &&
                formData.contributionEndAge >= profile.retirementAge
                  ? `Contributions already end when you retire at ${profile.retirementAge}, so this changes nothing.`
                  : spouse
                    ? `Your age, not your spouse’s, in the year they stop contributing, such as when they retire. Leave blank for them to contribute until you retire at ${profile.retirementAge}.`
                    : 'Your age in the year contributions stop, if before you retire: leaving a job early, or a spouse who stops working first. Leave blank to contribute until retirement.'}
              </p>
            </div>

          </div>
        </Collapse>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="btn btn-ghost">
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          {account ? 'Save changes' : 'Add account'}
        </button>
      </div>
    </form>
  );
}
