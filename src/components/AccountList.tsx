import { useEffect, useState } from 'react';
import { Collapse } from './Collapse';
import { useListForm } from '../hooks/useListForm';
import { DiscardChangesDialog } from './DiscardChangesDialog';
import { Account, Profile, YearlyAccountBalance, getAccountTypeLabel, getTaxTreatment } from '../types';
import type { ContributionLimitIssue } from '../countries/usa/contributionLimits';
import { employerSubAccountId } from '../utils/employerSubAccounts';
import { AccountForm } from './AccountForm';
import { CHART_COLORS } from '../utils/constants';
import { getDefaultWithdrawalAge, birthYearFromAge } from '../utils/withdrawalDefaults';
import { effectiveRetirementAge } from '../utils/projections';
import { isCouplePlan, isSpouseAccount } from '../utils/couple';
import type { CountryConfig } from '../countries';

interface AccountListProps {
  accounts: Account[];
  profile: Profile;
  countryConfig: CountryConfig;
  onAdd: (account: Account) => void;
  onUpdate: (account: Account) => void;
  onDelete: (id: string) => void;
  /** Whether an open form holds changes not yet added to the plan. */
  onDraftChange: (hasDraft: boolean) => void;
  /** The projection's first year, for this year's contributions. */
  firstYear?: YearlyAccountBalance;
  /** Years in which contributions exceed IRS limits (US only). */
  limitIssues?: ContributionLimitIssue[];
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * This year's contribution as the projection computes it (percent-of-pay
 * included), with employer money added and broken out for screen readers.
 */
function ContributionLine({
  account,
  firstYear,
  currentAge,
  spouse,
}: {
  account: Account;
  firstYear?: YearlyAccountBalance;
  currentAge: number;
  /** The account counts as the spouse's (a couple's plan, marked theirs). */
  spouse: boolean;
}) {
  // An end age already reached (the plan's age moved past it) stops every
  // contribution; say so rather than show +$0.
  if (account.contributionEndAge !== undefined && account.contributionEndAge <= currentAge) {
    return (
      <div className="text-caption text-ink-2">Stopped at {account.contributionEndAge}</div>
    );
  }
  const own = firstYear ? firstYear.contributions[account.id] ?? 0 : account.annualContribution;
  // A Roth 401(k)'s pre-tax employer money is recorded on its generated balance.
  const employer =
    (firstYear?.employerContributions[account.id] ?? 0) +
    (firstYear?.employerContributions[employerSubAccountId(account.id)] ?? 0);
  const breakdown =
    employer > 0
      ? spouse
        ? `${formatCurrency(own)} from your spouse and ${formatCurrency(employer)} from their employer this year`
        : `${formatCurrency(own)} from you and ${formatCurrency(employer)} from your employer this year`
      : undefined;
  return (
    <div className="num text-caption text-ink-2" title={breakdown}>
      +{formatCurrency(own + employer)}/yr
      {breakdown && <span className="sr-only"> ({breakdown})</span>}
    </div>
  );
}

function getTaxTreatmentColor(type: Account['type']): string {
  const treatment = getTaxTreatment(type);
  return CHART_COLORS[treatment];
}

export function AccountList({
  accounts,
  profile,
  countryConfig,
  onAdd,
  onUpdate,
  onDelete,
  onDraftChange,
  firstYear,
  limitIssues = [],
}: AccountListProps) {
  const [showForm, setShowForm] = useState(false);
  const { rootProps, headingProps, opened, closed, focusList } = useListForm();
  const [editingAccount, setEditingAccount] = useState<Account | undefined>();
  // Whether the open form has unsaved changes, and the item whose Edit was
  // tapped meanwhile, waiting on the discard question.
  const [dirty, setDirty] = useState(false);
  const [pendingEdit, setPendingEdit] = useState<Account | null>(null);
  // A spouse flag left from when the plan was a couple's is ignored.
  const couple = isCouplePlan(profile, countryConfig.code);

  const hasDraft = showForm && dirty;
  useEffect(() => {
    onDraftChange(hasDraft);
    return () => onDraftChange(false);
  }, [hasDraft, onDraftChange]);

  const handleSave = (account: Account) => {
    if (editingAccount) {
      onUpdate(account);
    } else {
      onAdd(account);
    }
    setShowForm(false);
    closed(editingAccount?.id);
  };

  const openEditor = (account: Account) => {
    setEditingAccount(account);
    setShowForm(true);
    opened();
  };

  const handleEdit = (account: Account) => {
    if (showForm && editingAccount?.id === account.id) return;
    if (showForm && dirty) setPendingEdit(account);
    else openEditor(account);
  };

  const handleAdd = () => {
    setEditingAccount(undefined);
    setShowForm(true);
    opened();
  };

  // Deleting what the open form is editing closes the form: saving it
  // afterwards would update nothing.
  const handleDelete = (id: string) => {
    if (editingAccount?.id === id) setShowForm(false);
    onDelete(id);
    focusList();
  };

  // The form keeps its account while it animates closed, so it is only
  // replaced when the form opens again.
  const handleCancel = () => {
    setShowForm(false);
    closed(editingAccount?.id);
  };

  const totalBalance = accounts.reduce((sum, acc) => sum + acc.balance, 0);

  return (
    <div {...rootProps}>
      <Collapse open={showForm}>
        <div className="rounded-xl bg-well px-3.5 py-4 mb-3">
          <h4 {...headingProps} className="type-heading mb-3 outline-none">
            {editingAccount ? 'Edit account' : 'New account'}
          </h4>
          <AccountForm
            key={editingAccount?.id ?? 'new'}
            account={editingAccount}
            profile={profile}
            onSave={handleSave}
            onCancel={handleCancel}
            onDirtyChange={setDirty}
          />
        </div>
      </Collapse>

      {accounts.length === 0 && !showForm ? (
        <p className="text-ink-2 text-sm py-3">
          Add an account to see your projections.
        </p>
      ) : (
        <ul>
          {accounts.map(account => {
            const typeLabel = `${isSpouseAccount(account, couple) ? 'Spouse’s ' : ''}${getAccountTypeLabel(account.type)}`;
            const fromAge = `from age ${account.withdrawalRules?.startAge ?? getDefaultWithdrawalAge(account, effectiveRetirementAge(profile), countryConfig, birthYearFromAge(profile.currentAge))}`;
            return (
              <li
                key={account.id}
                className="group grid grid-cols-[8px_minmax(0,1fr)_auto_auto] items-center gap-x-3 py-2.5 border-b border-hair"
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: getTaxTreatmentColor(account.type) }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink truncate">{account.name}</div>
                  {/* Wraps between the two rather than cutting either short. */}
                  <div className="text-caption text-ink-2">
                    {typeLabel}, <span className="whitespace-nowrap">{fromAge}</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="num text-sm font-medium text-ink">{formatCurrency(account.balance)}</div>
                  <ContributionLine
                    account={account}
                    firstYear={firstYear}
                    currentAge={profile.currentAge}
                    spouse={isSpouseAccount(account, couple)}
                  />
                </div>
                <div className="flex -mr-1.5 pointer-coarse:gap-2 pointer-coarse:[--hit-x:-4px]">
                  <button
                    data-edit={account.id}
                    onClick={() => handleEdit(account)}
                    className="icon-btn w-7 h-7"
                    title="Edit"
                    aria-label={`Edit ${account.name}`}
                  >
                    <svg className="w-[15px] h-[15px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    </svg>
                  </button>
                  <button
                    onClick={() => handleDelete(account.id)}
                    className="icon-btn w-7 h-7 hover:text-bad"
                    title="Delete"
                    aria-label={`Delete ${account.name}`}
                  >
                    <svg className="w-[15px] h-[15px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              </li>
            );
          })}

          {accounts.length > 0 && (
            <li className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3 pt-2.5">
              <span className="text-sm font-medium text-ink-2">Total</span>
              <span className="num text-sm font-semibold text-ink">{formatCurrency(totalBalance)}</span>
              {/* As wide as the rows’ two buttons, so the amounts line up. */}
              <span aria-hidden="true" className="w-[3.125rem] pointer-coarse:w-[3.625rem]" />
            </li>
          )}
        </ul>
      )}

      {limitIssues.length > 0 && (
        <div className="mt-3 border-l-2 border-warn pl-3 space-y-1.5">
          <h4 className="text-ui font-semibold text-warn">Over the IRS limit</h4>
          {limitIssues.map(issue => (
            <p key={`${issue.kind}-${issue.accountIds.join()}`} className="text-caption text-ink">{issue.message}</p>
          ))}
          {couple && !accounts.some(a => a.spouse) && (
            <p className="text-caption text-ink-2">
              Limits are per person. If some of these are your spouse’s, edit the account and set Whose account.
            </p>
          )}
        </div>
      )}

      <Collapse open={!showForm}>
        <button data-add onClick={handleAdd} className="btn btn-primary w-full mt-3">
          Add account
        </button>
      </Collapse>

      <DiscardChangesDialog
        open={pendingEdit !== null}
        name={editingAccount?.name ?? 'the new account'}
        onKeep={() => setPendingEdit(null)}
        onDiscard={() => {
          if (pendingEdit) openEditor(pendingEdit);
          setPendingEdit(null);
        }}
      />
    </div>
  );
}
