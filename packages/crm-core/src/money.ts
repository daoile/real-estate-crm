/**
 * The unit money is held in.
 *
 * Every amount is an integer count of its currency's minor unit. The unit follows the currency: the seven ISO 4217
 * currencies printed with three decimals (KWD 12.345) are held × 1000; every other currency is held × 100, including the
 * ones printed with no decimals (JPY, KRW …). Fields are named `*Cents`; "cents" means "the currency's minor units".
 *
 * This is the ONE place a printed amount becomes a held one and back: no literal 100 anywhere else.
 */

/** ISO 4217 currencies with three decimals — the standard's own list, not the runtime's locale data. */
export const THREE_DECIMAL_CURRENCIES = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'] as const;

const THREE = new Set<string>(THREE_DECIMAL_CURRENCIES);

function code(currency: string | null | undefined): string {
  return (currency ?? '').trim().toUpperCase();
}

/** Decimals an amount of this currency is held with: 3 or 2. An unknown or missing code is 2. */
export function minorUnitDigits(currency: string | null | undefined): 2 | 3 {
  return THREE.has(code(currency)) ? 3 : 2;
}

/** Minor units in one unit of the currency: 1000 or 100. */
export function minorUnitFactor(currency: string | null | undefined): 100 | 1000 {
  return THREE.has(code(currency)) ? 1000 : 100;
}

/**
 * A printed amount → integer minor units. A stored double is one ulp from wrong (1.005 × 100 is
 * 100.49999999999999), so the product is first rounded at four further decimals and `Math.round` decides after —
 * the rule `unitsToCents` (accounting-utils) already applied for two decimals. Not a finite number → 0.
 */
export function toMinorUnits(printed: number | null | undefined, currency: string | null | undefined): number {
  if (typeof printed !== 'number' || !Number.isFinite(printed)) return 0;
  return Math.round(Number((printed * minorUnitFactor(currency)).toFixed(4)));
}

/** Integer minor units → the printed amount, as a number. */
export function fromMinorUnits(minor: number | null | undefined, currency: string | null | undefined): number {
  if (typeof minor !== 'number' || !Number.isFinite(minor)) return 0;
  return minor / minorUnitFactor(currency);
}

/** A printed amount rounded to the currency's own precision (what `Math.round(x * 100) / 100` did for two decimals). */
export function roundToMinorUnit(printed: number | null | undefined, currency: string | null | undefined): number {
  return fromMinorUnits(toMinorUnits(printed, currency), currency);
}

/** Minor units as a plain decimal string with the currency's decimals: `"12.345"`, `"12.34"`, `"-0.50"`. */
export function minorUnitsToFixed(minor: number | null | undefined, currency: string | null | undefined): string {
  return fromMinorUnits(minor, currency).toFixed(minorUnitDigits(currency));
}

export interface FormatMoneyAmountOptions {
  /** `'currency'` (default) prints the symbol or code; `'decimal'` prints the number alone. */
  readonly style?: 'currency' | 'decimal';
  /** `Intl`'s currencyDisplay — `'symbol'` (default), `'code'`, `'narrowSymbol'`, `'name'`. */
  readonly currencyDisplay?: 'symbol' | 'code' | 'narrowSymbol' | 'name';
  /**
   * How many decimals print.
   *  - `'auto'` (default): with `style: 'currency'`, the decimals the locale data gives that currency — what a bare
   *    `Intl.NumberFormat(locale, { style: 'currency', currency })` always printed (AED 12.34, KWD 12.345, ¥1,234);
   *    with `style: 'decimal'`, the held decimals.
   *  - `'held'`: the decimals the amount is held with — three for the three-decimal currencies, two for every
   *    other (what a fixed `minimumFractionDigits: 2, maximumFractionDigits: 2` printed).
   *  - `'none'`: no decimals (chart axes, headline tiles).
   */
  readonly decimals?: 'auto' | 'held' | 'none';
  /** `Intl`'s signDisplay. */
  readonly signDisplay?: 'auto' | 'always' | 'never' | 'exceptZero';
}

/**
 * Minor units for display, through `Intl.NumberFormat`. Never throws on a render path: an unknown locale or
 * currency code prints the plain number (with the code, when there is one).
 */
export function formatMoneyAmount(
  minor: number | null | undefined,
  currency: string | null | undefined,
  locale: string,
  options: FormatMoneyAmountOptions = {},
): string {
  const value = fromMinorUnits(minor, currency);
  const c = code(currency);
  const style = options.style ?? 'currency';
  const asCurrency = style === 'currency' && /^[A-Z]{3}$/.test(c);
  const mode = options.decimals ?? 'auto';
  const held = minorUnitDigits(currency);
  // 'auto' + a real currency: leave the decimals to the locale data, as the bare Intl call did.
  const digits = mode === 'none' ? 0 : mode === 'held' || !asCurrency ? held : undefined;
  const base = {
    ...(digits !== undefined ? { minimumFractionDigits: digits, maximumFractionDigits: digits } : {}),
    ...(options.signDisplay ? { signDisplay: options.signDisplay } : {}),
  };
  try {
    if (asCurrency) {
      return new Intl.NumberFormat(locale, {
        ...base,
        style: 'currency',
        currency: c,
        ...(options.currencyDisplay ? { currencyDisplay: options.currencyDisplay } : {}),
      }).format(value);
    }
    return new Intl.NumberFormat(locale, base).format(value);
  } catch {
    const plain = value.toFixed(digits ?? held);
    return style === 'currency' && c ? `${c} ${plain}` : plain;
  }
}
