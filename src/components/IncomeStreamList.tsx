import { useEffect, useState } from 'react';
import { Collapse } from './Collapse';
import { useListForm } from '../hooks/useListForm';
import { DiscardChangesDialog } from './DiscardChangesDialog';
import { IncomeStream, getIncomeTaxTreatmentLabel } from '../types';
import { IncomeStreamForm } from './IncomeStreamForm';
import { CHART_COLORS } from '../utils/constants';
import { useCountry } from '../contexts/CountryContext';

interface IncomeStreamListProps {
  incomeStreams: IncomeStream[];
  onAdd: (stream: IncomeStream) => void;
  onUpdate: (stream: IncomeStream) => void;
  onDelete: (id: string) => void;
  /** Whether an open form holds changes not yet added to the plan. */
  onDraftChange: (hasDraft: boolean) => void;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

function getTaxTreatmentColor(treatment: IncomeStream['taxTreatment']): string {
  switch (treatment) {
    case 'social_security': return CHART_COLORS.socialSecurity;
    case 'fully_taxable': return CHART_COLORS.pension;
    case 'other_income': return CHART_COLORS.otherIncome;
    case 'tax_free': return CHART_COLORS.taxFreeIncome;
  }
}

export function IncomeStreamList({ incomeStreams, onAdd, onUpdate, onDelete, onDraftChange }: IncomeStreamListProps) {
  const { country } = useCountry();
  const [showForm, setShowForm] = useState(false);
  const { rootProps, headingProps, opened, closed, focusList } = useListForm();
  const [editingStream, setEditingStream] = useState<IncomeStream | undefined>();
  // Whether the open form has unsaved changes, and the item whose Edit was
  // tapped meanwhile, waiting on the discard question.
  const [dirty, setDirty] = useState(false);
  const [pendingEdit, setPendingEdit] = useState<IncomeStream | null>(null);

  const hasDraft = showForm && dirty;
  useEffect(() => {
    onDraftChange(hasDraft);
    return () => onDraftChange(false);
  }, [hasDraft, onDraftChange]);

  const handleSave = (stream: IncomeStream) => {
    if (editingStream) {
      onUpdate(stream);
    } else {
      onAdd(stream);
    }
    setShowForm(false);
    closed(editingStream?.id);
  };

  const openEditor = (stream: IncomeStream) => {
    setEditingStream(stream);
    setShowForm(true);
    opened();
  };

  const handleEdit = (stream: IncomeStream) => {
    if (showForm && editingStream?.id === stream.id) return;
    if (showForm && dirty) setPendingEdit(stream);
    else openEditor(stream);
  };

  const handleAdd = () => {
    setEditingStream(undefined);
    setShowForm(true);
    opened();
  };

  // Deleting what the open form is editing closes the form: saving it
  // afterwards would update nothing.
  const handleDelete = (id: string) => {
    if (editingStream?.id === id) setShowForm(false);
    onDelete(id);
    focusList();
  };

  // The form keeps its stream while it animates closed, so it is only
  // replaced when the form opens again.
  const handleCancel = () => {
    setShowForm(false);
    closed(editingStream?.id);
  };

  const totalMonthly = incomeStreams.reduce((sum, s) => sum + s.monthlyAmount, 0);

  return (
    <div {...rootProps}>
      <Collapse open={showForm}>
        <div className="rounded-xl bg-well px-3.5 py-4 mb-3">
          <h4 {...headingProps} className="type-heading mb-3 outline-none">
            {editingStream ? 'Edit income stream' : 'New income stream'}
          </h4>
          <IncomeStreamForm
            key={editingStream?.id ?? 'new'}
            incomeStream={editingStream}
            onSave={handleSave}
            onCancel={handleCancel}
            onDirtyChange={setDirty}
          />
        </div>
      </Collapse>

      {incomeStreams.length === 0 && !showForm ? (
        <p className="text-ink-2 text-sm py-3">
          {country === 'CA'
            ? 'Add a spouse’s CPP or OAS, pensions, or other income you expect in retirement.'
            : 'Add Social Security, pensions, or other income you expect in retirement.'}
        </p>
      ) : (
        <ul>
          {incomeStreams.map(stream => (
            <li
              key={stream.id}
              className="grid grid-cols-[8px_minmax(0,1fr)_auto_auto] items-center gap-x-3 py-2.5 border-b border-hair"
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: getTaxTreatmentColor(stream.taxTreatment) }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink truncate">{stream.name}</div>
                <div className="text-caption text-ink-2 truncate">
                  {country === 'CA' && stream.taxTreatment === 'social_security'
                    ? 'US Social Security'
                    : getIncomeTaxTreatmentLabel(stream.taxTreatment)}, age {stream.startAge}{stream.endAge ? `–${stream.endAge}` : '+'}
                </div>
              </div>
              <div className="text-right">
                <div className="num text-sm font-medium text-ink">{formatCurrency(stream.monthlyAmount)}/mo</div>
                <div className="num text-caption text-ink-2">{formatCurrency(stream.monthlyAmount * 12)}/yr</div>
              </div>
              <div className="flex -mr-1.5 pointer-coarse:gap-2 pointer-coarse:[--hit-x:-4px]">
                <button
                  data-edit={stream.id}
                  onClick={() => handleEdit(stream)}
                  className="icon-btn w-7 h-7"
                  title="Edit"
                  aria-label={`Edit ${stream.name}`}
                >
                  <svg className="w-[15px] h-[15px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </button>
                <button
                  onClick={() => handleDelete(stream.id)}
                  className="icon-btn w-7 h-7 hover:text-bad"
                  title="Delete"
                  aria-label={`Delete ${stream.name}`}
                >
                  <svg className="w-[15px] h-[15px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            </li>
          ))}

          {incomeStreams.length > 0 && (
            <li className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3 pt-2.5">
              <span className="text-sm font-medium text-ink-2">Total when all are paying</span>
              <span className="num text-sm font-semibold text-ink">
                {formatCurrency(totalMonthly)}/mo
              </span>
              {/* As wide as the rows’ two buttons, so the amounts line up. */}
              <span aria-hidden="true" className="w-[3.125rem] pointer-coarse:w-[3.625rem]" />
            </li>
          )}
        </ul>
      )}

      <Collapse open={!showForm}>
        <button data-add onClick={handleAdd} className="btn btn-primary w-full mt-3">
          Add income stream
        </button>
      </Collapse>

      <DiscardChangesDialog
        open={pendingEdit !== null}
        name={editingStream?.name ?? 'the new income stream'}
        onKeep={() => setPendingEdit(null)}
        onDiscard={() => {
          if (pendingEdit) openEditor(pendingEdit);
          setPendingEdit(null);
        }}
      />
    </div>
  );
}
