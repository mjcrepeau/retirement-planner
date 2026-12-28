import type { ComponentProps, ReactNode } from 'react';
import { SegmentedControl } from './SegmentedControl';
import { useLiveValue, type SettlingState } from '../hooks/settlingState';

type SegmentedControlProps<T extends string> = ComponentProps<typeof SegmentedControl<T>>;

/**
 * A SegmentedControl bound to a SettlingState: it reads and sets the live
 * value, so a tap re-renders the strip alone.
 */
export function SettlingSegmentedControl<T extends string>({
  state,
  ...props
}: Omit<SegmentedControlProps<T>, 'value' | 'onChange'> & { state: SettlingState<T> }) {
  const value = useLiveValue(state);
  return <SegmentedControl {...props} value={value} onChange={state.set} />;
}

/** Renders from the live value, for text that should follow a tap at once. */
export function LiveValue<T>({ state, children }: { state: SettlingState<T>; children: (value: T) => ReactNode }) {
  return children(useLiveValue(state));
}

/**
 * The results of one tab (`shown`, the settled tab). While the live tab
 * differs, a newly tapped tab is waiting for the underline to come to rest,
 * and the results on show dim (`.tab-panel[data-pending]`).
 */
export function TabPanelFrame<T>({
  state,
  shown,
  children,
}: {
  state: SettlingState<T>;
  shown: T;
  children: ReactNode;
}) {
  const live = useLiveValue(state);
  return (
    <div className="tab-panel space-y-12" data-pending={!Object.is(live, shown) || undefined}>
      {children}
    </div>
  );
}
