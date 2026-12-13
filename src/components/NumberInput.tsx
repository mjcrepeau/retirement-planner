import { useState, useEffect, useCallback } from 'react';

interface NumberInputProps {
  /** Undefined shows an empty field (with `onClear`, for optional values). */
  value: number | undefined;
  onChange: (value: number) => void;
  /**
   * Makes the field optional: leaving it empty calls this instead of
   * committing `defaultValue`.
   */
  onClear?: () => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  placeholder?: string;
  /** If true, treats value as a decimal (0.05) but displays as percentage (5) */
  isPercentage?: boolean;
  /** Number of decimal places to show */
  decimals?: number;
  /** Default value when input is empty or invalid */
  defaultValue?: number;
  /** Marks the field as failing validation (red outline, aria-invalid). */
  invalid?: boolean;
  id?: string;
  /** Accessible name, for inputs whose visible label is shared (a table header). */
  ariaLabel?: string;
}

export function NumberInput({
  value,
  onChange,
  onClear,
  min,
  max,
  step,
  className,
  placeholder,
  isPercentage = false,
  decimals = 0,
  defaultValue = 0,
  invalid = false,
  id,
  ariaLabel,
}: NumberInputProps) {
  // The resting display: grouped thousands ("150,000") so large balances
  // read at a glance. While the field is focused the raw digits are shown,
  // so typing and selecting aren't fighting the separators.
  const toDisplayValue = useCallback((val: number | undefined): string => {
    if (val === undefined) return '';
    const displayVal = isPercentage ? val * 100 : val;
    return displayVal.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }, [isPercentage, decimals]);

  const toEditValue = useCallback((val: number): string => {
    const displayVal = isPercentage ? val * 100 : val;
    return decimals > 0 ? displayVal.toFixed(decimals) : String(Math.round(displayVal));
  }, [isPercentage, decimals]);

  // Convert display value back to actual value (separators are ignored).
  const toActualValue = useCallback((displayVal: string): number => {
    const parsed = parseFloat(displayVal.replace(/[^0-9.-]/g, ''));
    if (isNaN(parsed)) return defaultValue;
    return isPercentage ? parsed / 100 : parsed;
  }, [isPercentage, defaultValue]);

  // Local string state for the input
  const [localValue, setLocalValue] = useState(() => toDisplayValue(value));

  // Sync local value when prop changes (e.g., reset)
  useEffect(() => {
    setLocalValue(toDisplayValue(value));
  }, [value, toDisplayValue]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Allow any input while typing (including empty, partial numbers, etc.)
    setLocalValue(e.target.value);
  };

  const handleFocus = () => {
    if (localValue.trim() === '') return;
    setLocalValue(toEditValue(toActualValue(localValue)));
  };

  const handleBlur = () => {
    if (onClear && localValue.trim() === '') {
      onClear();
      setLocalValue('');
      return;
    }
    // On blur, parse and commit the value
    let actualValue = toActualValue(localValue);

    // Round to nearest integer when no decimals requested (for age inputs, etc.)
    if (decimals === 0 && !isPercentage) {
      actualValue = Math.round(actualValue);
    }

    // Apply min/max constraints
    let constrainedValue = actualValue;
    if (min !== undefined && constrainedValue < (isPercentage ? min / 100 : min)) {
      constrainedValue = isPercentage ? min / 100 : min;
    }
    if (max !== undefined && constrainedValue > (isPercentage ? max / 100 : max)) {
      constrainedValue = isPercentage ? max / 100 : max;
    }

    // Update parent with constrained value
    onChange(constrainedValue);

    // Update local display to show the final formatted value
    setLocalValue(toDisplayValue(constrainedValue));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleBlur();
      (e.target as HTMLInputElement).blur();
    }
  };

  return (
    <input
      id={id}
      aria-label={ariaLabel}
      type="text"
      inputMode="decimal"
      aria-invalid={invalid || undefined}
      value={localValue}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      className={className}
      min={min}
      max={max}
      step={step}
    />
  );
}
