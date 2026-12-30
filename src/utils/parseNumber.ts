/** Powers of ten for each suffix (scaled in decimal, so 1.1k is exactly 1100). */
const SUFFIX_EXPONENTS: Record<string, number> = { k: 3, m: 6, b: 9 };

/**
 * The largest dollar amount a field takes and a plan file may hold
 * (1 trillion). One limit for both, so a plan typed in can be exported and
 * read back.
 */
export const MAX_AMOUNT = 1e12;

/**
 * Parse what someone typed into a number field. Thousands separators, a
 * dollar sign, a percent sign and spaces are ignored; a k, m or b suffix
 * (any case) multiplies by a thousand, a million or a billion, so "150k" is
 * 150000 and "1.5m" is 1500000. Anything else (other letters, "1e9", "12-3")
 * returns null, so the field can keep its previous value rather than guess.
 * Blank input also returns null; callers decide what blank means.
 */
export function parseNumberInput(text: string): number | null {
  const cleaned = text
    .replace(/[\s,$%_]/g, '')
    .replace(/−/g, '-'); // typographic minus
  const match = /^([-+]?)(\d+(?:\.\d*)?|\.\d+)([kmb])?$/i.exec(cleaned);
  if (!match) return null;
  const [, sign, digits, suffix] = match;
  const value = Number(suffix ? `${digits}e${SUFFIX_EXPONENTS[suffix.toLowerCase()]}` : digits);
  if (!Number.isFinite(value)) return null;
  return sign === '-' ? -value : value;
}
