import { Callout } from './Callout';
import type { Profile } from '../types';

/** Shown when life expectancy leaves the plan no years of retirement. */
export function AgesCallout({ profile }: { profile: Profile }) {
  return (
    <Callout tone="warn" title="Check your ages">
      Life expectancy ({profile.lifeExpectancy}) should be later than{' '}
      {profile.retirementAge <= profile.currentAge
        ? `your current age (${profile.currentAge})`
        : `retirement age (${profile.retirementAge})`}
      , so the plan has years of retirement to simulate.
    </Callout>
  );
}
