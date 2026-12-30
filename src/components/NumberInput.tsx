import { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { MAX_AMOUNT, parseNumberInput } from '../utils/parseNumber';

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

  // Convert display value back to actual value (separators are ignored, and
  // k/m/b suffixes scale it). Null when the text isn't a number at all;
  // blank is the default value.
  const toActualValue = useCallback((displayVal: string): number | null => {
    if (displayVal.trim() === '') return defaultValue;
    const parsed = parseNumberInput(displayVal);
    if (parsed === null) return null;
    return isPercentage ? parsed / 100 : parsed;
  }, [isPercentage, defaultValue]);

  // Local string state for the input
  const [localValue, setLocalValue] = useState(() => toDisplayValue(value));

  // Sync local value when prop changes (e.g., reset)
  useEffect(() => {
    setLocalValue(toDisplayValue(value));
  }, [value, toDisplayValue]);

  // Whether the text was edited since the field was focused. A field that
  // was only visited commits nothing: its text is the value rounded for
  // display (or a default shown for an unset value), and committing that
  // would change a number nobody typed.
  const edited = useRef(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Allow any input while typing (including empty, partial numbers, etc.)
    edited.current = true;
    setLocalValue(e.target.value);
  };

  // Swapping "40,000" for "40000" on focus moves the caret to the end, which
  // drops the select-all a keyboard focus (Tab) gives: typing then appended
  // to the old value. So a focus that didn't come from a pointer selects the
  // whole new value again once it is on screen. A click or tap keeps the
  // caret where it was placed.
  const inputRef = useRef<HTMLInputElement>(null);
  const pointerDownAt = useRef(-Infinity);
  const selectAfterSwap = useRef(false);

  useLayoutEffect(() => {
    if (!selectAfterSwap.current) return;
    selectAfterSwap.current = false;
    if (document.activeElement === inputRef.current) inputRef.current?.select();
  });

  const handlePointerDown = () => {
    if (document.activeElement !== inputRef.current) pointerDownAt.current = performance.now();
  };

  const handleFocus = () => {
    const fromPointer = performance.now() - pointerDownAt.current < 1000;
    pointerDownAt.current = -Infinity;
    if (localValue.trim() === '') return;
    const actual = toActualValue(localValue);
    if (actual === null) return;
    const editValue = toEditValue(actual);
    if (editValue === localValue) return;
    selectAfterSwap.current = !fromPointer;
    setLocalValue(editValue);
  };

  const handleBlur = () => {
    if (!edited.current) {
      setLocalValue(toDisplayValue(value));
      return;
    }
    edited.current = false;
    if (onClear && localValue.trim() === '') {
      onClear();
      setLocalValue('');
      return;
    }
    // On blur, parse and commit the value
    const parsed = toActualValue(localValue);
    if (parsed === null) {
      // Not a number ("abc", "1e9"): keep the previous value rather than guess.
      setLocalValue(toDisplayValue(value));
      return;
    }
    let actualValue = parsed;

    // Round to nearest integer when no decimals requested (for age inputs, etc.)
    if (decimals === 0 && !isPercentage) {
      actualValue = Math.round(actualValue);
    } else if (isPercentage) {
      // Keep what the field shows: "4.95" in a one-decimal field would
      // otherwise be stored as 4.95% under a display of 5.0%.
      actualValue = Number((actualValue * 100).toFixed(decimals)) / 100;
    }

    // Apply min/max constraints
    let constrainedValue = actualValue;
    if (min !== undefined && constrainedValue < (isPercentage ? min / 100 : min)) {
      constrainedValue = isPercentage ? min / 100 : min;
    }
    if (max !== undefined && constrainedValue > (isPercentage ? max / 100 : max)) {
      constrainedValue = isPercentage ? max / 100 : max;
    }
    // No amount is larger than a plan file may hold ("2000b").
    if (!isPercentage) constrainedValue = Math.min(constrainedValue, MAX_AMOUNT);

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
      ref={inputRef}
      id={id}
      aria-label={ariaLabel}
      type="text"
      inputMode="decimal"
      aria-invalid={invalid || undefined}
      value={localValue}
      onChange={handleChange}
      onPointerDown={handlePointerDown}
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
