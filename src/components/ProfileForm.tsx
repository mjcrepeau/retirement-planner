import { Profile, FilingStatus } from '../types';
import { NumberInput } from './NumberInput';
import { Collapse } from './Collapse';
import { Tooltip } from './Tooltip';
import { useCountry } from '../contexts/CountryContext';
import { DEFAULT_SALARY_GROWTH } from '../utils/constants';
import { OAS_MAX_MONTHLY } from '../countries/canada/constants';

interface ProfileFormProps {
  profile: Profile;
  onChange: (profile: Profile) => void;
}


export function ProfileForm({ profile, onChange }: ProfileFormProps) {
  const { country } = useCountry();

  const handleChange = (field: keyof Profile, value: number | string) => {
    onChange({
      ...profile,
      [field]: value,
    });
  };

  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-2 gap-3 items-end">
        <div>
          <label className="field-label">
            Current age
          </label>
          <NumberInput
            value={profile.currentAge}
            onChange={(val) => handleChange('currentAge', val)}
            min={18}
            max={100}
            defaultValue={35}
            className="field"
          />
        </div>

        <div>
          <label className="field-label">
            Retirement age
          </label>
          <NumberInput
            value={profile.retirementAge}
            onChange={(val) => handleChange('retirementAge', val)}
            min={18}
            max={100}
            defaultValue={65}
            className="field"
          />
        </div>

        <div>
          <label className="field-label">
            Life expectancy
          </label>
          <NumberInput
            value={profile.lifeExpectancy}
            onChange={(val) => handleChange('lifeExpectancy', val)}
            min={18}
            max={120}
            defaultValue={90}
            className="field"
          />
        </div>

        {country === 'CA' && (
          <div className="col-span-2">
            <label className="field-label">
              Province
            </label>
            <select
              value={profile.region || 'ON'}
              onChange={(e) => handleChange('region', e.target.value)}
              className="field"
            >
              <option value="AB">Alberta</option>
              <option value="BC">British Columbia</option>
              <option value="MB">Manitoba</option>
              <option value="NB">New Brunswick</option>
              <option value="NL">Newfoundland and Labrador</option>
              <option value="NS">Nova Scotia</option>
              <option value="NT">Northwest Territories</option>
              <option value="NU">Nunavut</option>
              <option value="ON">Ontario</option>
              <option value="PE">Prince Edward Island</option>
              <option value="QC">Quebec</option>
              <option value="SK">Saskatchewan</option>
              <option value="YT">Yukon</option>
            </select>
          </div>
        )}

        {country === 'CA' && (
          <div className="col-span-2">
            <label className="field-label" htmlFor="profile-taxed-as">
              Taxed as
            </label>
            <select
              id="profile-taxed-as"
              value={profile.incomeSplitting ? 'couple' : 'single'}
              onChange={(e) => onChange({ ...profile, incomeSplitting: e.target.value === 'couple' })}
              className="field"
            >
              <option value="single">One person</option>
              <option value="couple">A couple, splitting income</option>
            </select>
            <Collapse open={!!profile.incomeSplitting}>
              <p className="field-hint">
                Tax is worked out as two people with half the income each. That is the best case: real income splitting has limits, mostly before 65, so tax can be understated. Add your spouse’s CPP and OAS as income streams.
              </p>
            </Collapse>
          </div>
        )}

        {country === 'US' && (
          <div>
            <label className="field-label">
              State tax rate (%)
            </label>
            <NumberInput
              value={profile.stateTaxRate || 0}
              onChange={(val) => handleChange('stateTaxRate', val)}
              min={0}
              max={15}
              isPercentage
              decimals={1}
              defaultValue={0.05}
              className="field"
            />
          </div>
        )}

        {country === 'US' && (
          <div className="col-span-2">
            <label className="field-label">
              Filing status
            </label>
            <select
              value={profile.filingStatus}
              onChange={(e) => handleChange('filingStatus', e.target.value as FilingStatus)}
              className="field"
            >
              <option value="single">Single</option>
              <option value="married_filing_jointly">Married filing jointly</option>
            </select>
          </div>
        )}
      </div>

      <h4 className="text-ui font-semibold text-ink pt-3.5 border-t border-hair">
        Earnings
      </h4>

      <div className="grid grid-cols-2 gap-3 items-end">
        <div>
          <label className="field-label">
            Salary ($/yr)
            <Tooltip text="Your gross pay this year. Optional: it lets workplace accounts take contributions as a share of pay and model your employer's contributions." />
          </label>
          <NumberInput
            value={profile.salary ?? 0}
            onChange={(val) => handleChange('salary', val)}
            min={0}
            defaultValue={0}
            className="field"
          />
        </div>

        <div>
          <label className="field-label">
            Raise per year (%)
            <Tooltip text="How much your salary grows each year until retirement. Contributions set as a share of pay grow with it." />
          </label>
          <NumberInput
            value={profile.salaryGrowthRate ?? DEFAULT_SALARY_GROWTH}
            onChange={(val) => handleChange('salaryGrowthRate', val)}
            min={0}
            max={20}
            isPercentage
            decimals={1}
            defaultValue={DEFAULT_SALARY_GROWTH}
            className="field"
          />
        </div>
      </div>

      {country === 'CA' && (
        <>
          <h4 className="text-ui font-semibold text-ink pt-3.5 border-t border-hair">
            Canada Pension Plan (CPP)
          </h4>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="field-label">
                Annual benefit at 65 (today's $)
                <Tooltip text="Your estimated annual CPP benefit at age 65, in today's dollars. If you start CPP earlier or later, this amount is automatically adjusted (−0.6%/month before 65, +0.7%/month after)." />
              </label>
              <NumberInput
                value={profile.socialSecurityBenefit || 0}
                onChange={(val) => handleChange('socialSecurityBenefit', val)}
                min={0}
                placeholder="0"
                defaultValue={0}
                className="field"
              />
            </div>

            <div>
              <label className="field-label">
                Start age
              </label>
              <NumberInput
                value={profile.socialSecurityStartAge || 65}
                onChange={(val) => handleChange('socialSecurityStartAge', val)}
                min={60}
                max={70}
                defaultValue={65}
                className="field"
              />
            </div>
          </div>
          <p className="field-hint">
            The default is the 2026 maximum CPP; most people get less. Use the estimate in your My Service Canada
            account.
          </p>
        </>
      )}

      {/* OAS Section - Canada Only */}
      {country === 'CA' && (
        <>
          <h4 className="text-ui font-semibold text-ink pt-3.5 border-t border-hair">
            Old Age Security (OAS)
          </h4>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="field-label">
                Annual benefit at 65 (today's $)
                <Tooltip text="Your estimated annual OAS pension at age 65, in today's dollars (the full pension is about $9,200/year in 2027). If you start OAS later, this amount is automatically adjusted (+0.6%/month after 65), and it rises 10% from age 75, so enter the age-65 amount, not a deferred one." />
              </label>
              {/* An unset amount means the full pension in the engine (an
                  explicit 0 means none), so show that rather than 0. */}
              <NumberInput
                value={profile.secondaryBenefitAmount ?? OAS_MAX_MONTHLY * 12}
                onChange={(val) => handleChange('secondaryBenefitAmount', val)}
                min={0}
                placeholder="0"
                defaultValue={0}
                className="field"
              />
            </div>

            <div>
              <label className="field-label">
                Start age
              </label>
              <NumberInput
                value={profile.secondaryBenefitStartAge || 65}
                onChange={(val) => handleChange('secondaryBenefitStartAge', val)}
                min={65}
                max={70}
                defaultValue={65}
                className="field"
              />
            </div>
          </div>
          <p className="field-hint">
            The default is the full OAS pension, which needs 40 years in Canada after age 18; with fewer you get
            less. Use the estimate in your My Service Canada account.
          </p>
        </>
      )}
    </div>
  );
}
