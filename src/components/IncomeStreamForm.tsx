import { useEffect, useId, useState } from 'react';
import { IncomeStream, IncomeTaxTreatment, getIncomeTaxTreatmentLabel } from '../types';
import { NumberInput } from './NumberInput';
import { focusFirstInvalid } from '../utils/focusInvalid';
import { v4 as uuidv4 } from 'uuid';
import { useCountry } from '../contexts/CountryContext';
import type { CountryCode } from '../countries';

interface IncomeStreamFormProps {
  incomeStream?: IncomeStream;
  onSave: (stream: IncomeStream) => void;
  onCancel: () => void;
  /** Told when the form starts or stops differing from what it opened with. */
  onDirtyChange?: (dirty: boolean) => void;
}


const TAX_TREATMENTS: IncomeTaxTreatment[] = ['social_security', 'fully_taxable', 'other_income', 'tax_free'];

const TAX_TREATMENT_DESCRIPTIONS: Record<CountryCode, Record<IncomeTaxTreatment, string>> = {
  US: {
    social_security: '0–85% taxable via the IRS provisional-income phase-in',
    fully_taxable: '100% taxable as ordinary income',
    other_income: '100% taxable as ordinary income',
    tax_free: 'Not included in taxable income (e.g., VA disability)',
  },
  CA: {
    social_security: 'US Social Security received in Canada: 85% taxable under the Canada–US tax treaty',
    fully_taxable: '100% taxable as ordinary income, like CPP, OAS and pensions',
    other_income: '100% taxable as ordinary income',
    tax_free: 'Not included in taxable income (e.g., a Veterans Affairs Canada disability pension)',
  },
};

/** New streams: Social Security at 67 in the US; CPP-like income at 65 in Canada. */
const NEW_STREAM_DEFAULTS: Record<CountryCode, { startAge: number; taxTreatment: IncomeTaxTreatment }> = {
  US: { startAge: 67, taxTreatment: 'social_security' },
  CA: { startAge: 65, taxTreatment: 'fully_taxable' },
};

function treatmentLabel(treatment: IncomeTaxTreatment, country: CountryCode): string {
  // In Canada this option is only for US Social Security received there.
  if (country === 'CA' && treatment === 'social_security') return 'US Social Security (85% taxable)';
  return getIncomeTaxTreatmentLabel(treatment);
}

export function IncomeStreamForm({ incomeStream, onSave, onCancel, onDirtyChange }: IncomeStreamFormProps) {
  const formId = useId();
  const { country } = useCountry();
  const newStreamDefaults = NEW_STREAM_DEFAULTS[country];
  const [formData, setFormData] = useState<Omit<IncomeStream, 'id'>>(() => {
    if (incomeStream) {
      const { id: _id, ...rest } = incomeStream;
      void _id;
      return rest;
    }
    return {
      name: '',
      monthlyAmount: 0,
      ...newStreamDefaults,
    };
  });

  const [initialData] = useState(formData);
  // Rising with inflation is also what an unset choice means.
  const text = (data: typeof formData) =>
    JSON.stringify({ ...data, inflationAdjusted: data.inflationAdjusted === false ? false : undefined });
  const dirty = text(formData) !== text(initialData);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const fixedPayment = formData.inflationAdjusted === false;

  const handleChange = (field: keyof Omit<IncomeStream, 'id'>, value: string | number) => {
    setFormData(prev => ({ ...prev, [field]: value }));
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
      newErrors.name = 'Name is required';
    }
    if (formData.monthlyAmount <= 0) {
      newErrors.monthlyAmount = 'Monthly amount must be greater than 0';
    }
    if (formData.startAge < 0 || formData.startAge > 120) {
      newErrors.startAge = 'Start age must be between 0 and 120';
    }
    if (formData.endAge !== undefined && formData.endAge < formData.startAge) {
      newErrors.endAge = 'Last age paid must be at or after the start age';
    } else if (formData.endAge !== undefined && (formData.endAge > 120 || !Number.isInteger(formData.endAge))) {
      newErrors.endAge = 'Last age paid must be a whole age, up to 120';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!validate()) {
      focusFirstInvalid(e.currentTarget);
      return;
    }
    // Store only the exception, so streams stay inflation-adjusted by default.
    const { inflationAdjusted, ...rest } = formData;
    onSave({
      id: incomeStream?.id || uuidv4(),
      ...rest,
      ...(inflationAdjusted === false ? { inflationAdjusted: false } : {}),
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
      <div>
        <label className="field-label" htmlFor={`${formId}-name`}>
          Name
        </label>
        <input
          id={`${formId}-name`}
          type="text"
          value={formData.name}
          onChange={(e) => handleChange('name', e.target.value)}
          placeholder={country === 'CA' ? 'Spouse’s CPP' : 'Social Security'}
          aria-invalid={errors.name ? true : undefined}
          className="field"
        />
        {errors.name && <p className="field-error" role="alert">{errors.name}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="field-label" htmlFor={`${formId}-monthly-amount`}>
            Monthly amount ($)
          </label>
          <NumberInput
            id={`${formId}-monthly-amount`}
            value={formData.monthlyAmount}
            onChange={(val) => handleChange('monthlyAmount', val)}
            min={0}
            defaultValue={0}
            invalid={!!errors.monthlyAmount}
            className="field"
          />
          {errors.monthlyAmount ? (
            <p className="field-error" role="alert">{errors.monthlyAmount}</p>
          ) : (
            <p className="field-hint">
              {fixedPayment
                ? 'The payment as it will be paid. It stays the same every year.'
                : "In today's dollars. Adjusted for inflation automatically."}
            </p>
          )}
        </div>

        <div>
          <label className="field-label" htmlFor={`${formId}-start-age`}>
            Start age
          </label>
          <NumberInput
            id={`${formId}-start-age`}
            value={formData.startAge}
            onChange={(val) => handleChange('startAge', val)}
            min={0}
            max={120}
            defaultValue={newStreamDefaults.startAge}
            invalid={!!errors.startAge}
            className="field"
          />
          {errors.startAge && <p className="field-error" role="alert">{errors.startAge}</p>}
        </div>
      </div>

      <div>
        <label className="field-label" htmlFor="stream-end-age">
          Last age paid <span className="font-normal">(optional, blank for life)</span>
        </label>
        <input
          id="stream-end-age"
          type="number"
          value={formData.endAge ?? ''}
          onChange={(e) => {
            const val = e.target.value === '' ? undefined : Number(e.target.value);
            setFormData(prev => ({ ...prev, endAge: val }));
            if (errors.endAge) {
              setErrors(prev => {
                const newErrors = { ...prev };
                delete newErrors.endAge;
                return newErrors;
              });
            }
          }}
          min={0}
          max={120}
          placeholder={String(Math.min(120, formData.startAge + 10))}
          aria-invalid={errors.endAge ? true : undefined}
          className="field"
        />
        {errors.endAge ? (
          <p className="field-error" role="alert">{errors.endAge}</p>
        ) : (
          <p className="field-hint">Paid through the year you reach this age, then stops.</p>
        )}
      </div>

      <div>
        <label className="field-label" htmlFor="stream-inflation">
          Cost-of-living increases
        </label>
        <select
          id="stream-inflation"
          value={fixedPayment ? 'fixed' : 'indexed'}
          onChange={(e) =>
            setFormData(prev => ({ ...prev, inflationAdjusted: e.target.value === 'indexed' }))
          }
          className="field"
        >
          <option value="indexed">Rises with inflation</option>
          <option value="fixed">Fixed payment, no increases</option>
        </select>
        <p className="field-hint">
          {country === 'CA' ? 'CPP and OAS rise' : 'Social Security rises'} with inflation. Many private pensions and annuities pay a fixed amount.
        </p>
      </div>

      <div>
        <label className="field-label" htmlFor={`${formId}-tax-treatment`}>
          Tax treatment
        </label>
        <select
          id={`${formId}-tax-treatment`}
          value={formData.taxTreatment}
          onChange={(e) => handleChange('taxTreatment', e.target.value as IncomeTaxTreatment)}
          className="field"
        >
          {TAX_TREATMENTS.map(treatment => (
            <option key={treatment} value={treatment}>
              {treatmentLabel(treatment, country)}
            </option>
          ))}
        </select>
        <p className="field-hint">
          {TAX_TREATMENT_DESCRIPTIONS[country][formData.taxTreatment]}
        </p>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="btn btn-ghost">
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          {incomeStream ? 'Save changes' : 'Add income stream'}
        </button>
      </div>
    </form>
  );
}
