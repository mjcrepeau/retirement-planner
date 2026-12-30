/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useCallback, useMemo, useRef, ReactNode, useEffect } from 'react';
import { CountryCode, CountryConfig, getCountryConfig } from '../countries';
import { Modal } from '../components/Modal';
import { useRetained } from '../hooks/useRetained';

interface CountryContextValue {
  country: CountryCode;
  config: CountryConfig;
  /**
   * Asks for confirmation, then opens a new plan with that country's
   * defaults and reloads the page.
   */
  setCountry: (country: CountryCode) => void;
  /**
   * Sets what a switch must pass before its confirmation shows (the app asks
   * about an unfinished form). Returns a function that removes it.
   */
  guardSwitch: (guard: SwitchGuard) => () => void;
}

/** Calls `proceed` once the switch may go ahead, or never. */
type SwitchGuard = (proceed: () => void) => void;

const CountryContext = createContext<CountryContextValue | undefined>(undefined);

interface CountryProviderProps {
  children: ReactNode;
  initialCountry?: CountryCode;
  /**
   * Called on a confirmed switch. Stores the new country and its default
   * plan, then reloads; the provider's own country doesn't change before.
   */
  onCountryChange?: (newCountry: CountryCode) => void;
}

// Load country from localStorage or use default
const getInitialCountry = (defaultCountry: CountryCode): CountryCode => {
  try {
    const stored = localStorage.getItem('retirement-planner-country');
    if (stored === 'US' || stored === 'CA') {
      return stored;
    }
  } catch (error) {
    console.error('Error loading country from localStorage:', error);
  }
  return defaultCountry;
};

export function CountryProvider({ children, initialCountry = 'US', onCountryChange }: CountryProviderProps) {
  // Fixed for the page's life: switching writes the new country to storage
  // and reloads (see confirmSwitch).
  const [country] = useState<CountryCode>(() => getInitialCountry(initialCountry));
  const config = useMemo<CountryConfig>(() => getCountryConfig(country), [country]);

  // Persist country to localStorage whenever it changes
  useEffect(() => {
    try {
      localStorage.setItem('retirement-planner-country', country);
    } catch (error) {
      console.error('Error saving country to localStorage:', error);
    }
  }, [country]);

  // Switching resets the plan, so it waits for confirmation in a dialog. The
  // dialog renders here, at the root, rather than beside the selector: the
  // selector sits inside glass, whose backdrop-filter would trap a fixed
  // overlay inside the toolbar.
  const [pendingCountry, setPendingCountry] = useState<CountryCode | null>(null);
  const shownCountry = useRetained(pendingCountry);

  const guard = useRef<SwitchGuard | null>(null);
  const guardSwitch = useCallback((next: SwitchGuard) => {
    guard.current = next;
    return () => {
      if (guard.current === next) guard.current = null;
    };
  }, []);

  const setCountry = useCallback((newCountry: CountryCode) => {
    if (newCountry === country) return;
    const ask = () => setPendingCountry(newCountry);
    if (guard.current) guard.current(ask);
    else ask();
  }, [country]);

  const cancelSwitch = useCallback(() => setPendingCountry(null), []);

  // The new country and its default plan are written to storage and the page
  // reloads, without changing this page's country first: a render with the
  // new country's config against the old plan's profile (a US state read as
  // a province) is wrong and logs warnings.
  const confirmSwitch = useCallback(() => {
    if (!pendingCountry) return;
    setPendingCountry(null);
    if (onCountryChange) {
      // Stores the country with its default profile, accounts and income
      // streams, then reloads.
      onCountryChange(pendingCountry);
      return;
    }
    try {
      localStorage.setItem('retirement-planner-country', pendingCountry);
      window.location.reload();
    } catch (error) {
      console.error('Error saving country to localStorage:', error);
    }
  }, [pendingCountry, onCountryChange]);

  return (
    <CountryContext.Provider value={{ country, config, setCountry, guardSwitch }}>
      {children}
      <Modal
        open={pendingCountry !== null}
        title={`Switch to ${shownCountry === 'CA' ? 'Canada' : 'the United States'}?`}
        onClose={cancelSwitch}
        actions={
          <>
            <button onClick={cancelSwitch} className="btn btn-ghost">Cancel</button>
            <button onClick={confirmSwitch} className="btn btn-primary">Switch country</button>
          </>
        }
      >
        <p>
          This opens a new plan with {shownCountry === 'CA' ? 'Canadian' : 'US'} default accounts, profile, and
          income streams, and your current economic assumptions. The plans you have are kept, and you can go
          back to them from the plan menu.
        </p>
      </Modal>
    </CountryContext.Provider>
  );
}

export function useCountry(): CountryContextValue {
  const context = useContext(CountryContext);
  if (!context) {
    throw new Error('useCountry must be used within a CountryProvider');
  }
  return context;
}
