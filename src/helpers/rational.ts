export interface Rational {
  numerator: number;
  denominator: number;
}

export type FractionDisplayFormat = 'mixed' | 'improper';

function gcd(a: number, b: number): number {
  while (b !== 0) {
    [a, b] = [b, a % b];
  }

  return a;
}

function makeRational(numerator: number, denominator: number): Rational | null {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    return null;
  }

  const divisor = gcd(Math.abs(numerator), denominator) || 1;
  return {
    numerator: numerator / divisor,
    denominator: denominator / divisor,
  };
}

// Decimals with more places than this are rounded so sums stay within exact integer range.
const maxDecimalPlaces = 6;
const approximateDenominator = 10 ** maxDecimalPlaces;

/** Approximate a finite number as a rational with a denominator of at most one million. */
export function rationalFromNumber(value: number): Rational | null {
  if (!Number.isFinite(value)) return null;
  return makeRational(Math.round(value * approximateDenominator), approximateDenominator);
}

export function rationalToNumber(value: Rational): number {
  return value.numerator / value.denominator;
}

export function addRationals(left: Rational, right: Rational): Rational | null {
  const commonDivisor = gcd(left.denominator, right.denominator);
  const leftMultiplier = right.denominator / commonDivisor;
  const rightMultiplier = left.denominator / commonDivisor;
  const numerator = left.numerator * leftMultiplier + right.numerator * rightMultiplier;
  const denominator = left.denominator * leftMultiplier;

  return makeRational(numerator, denominator);
}

function unquote(value: string): string {
  return value.replace(/`/g, '');
}

function parseInteger(value: string): Rational | null {
  const integer = Number(unquote(value));
  return makeRational(integer, 1);
}

function parseDecimal(value: string): Rational | null {
  const unquoted = unquote(value);
  const [whole, fraction = ''] = unquoted.split('.');
  if (fraction.length > maxDecimalPlaces) return rationalFromNumber(Number(unquoted));

  const denominator = 10 ** fraction.length;
  const numerator = Number(whole + fraction);

  return makeRational(numerator, denominator);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const quantityPatterns = new Map<string, RegExp>();

/** The pattern for a quantity followed by `unit`, built once per unit. */
function getQuantityPattern(unit: string): RegExp {
  let pattern = quantityPatterns.get(unit);
  if (!pattern) {
    const integer = '(?:`\\d+`|\\d+)';
    const decimal = '(?:`\\d+(?:\\.\\d+)?`|\\d+(?:\\.\\d+)?)';
    pattern = new RegExp(
      `^\\s*(?:(${integer})\\s+(${integer})\\s*\\/\\s*(${integer})|(${integer})\\s*\\/\\s*(${integer})|(${decimal}))\\s*${escapeRegExp(unit)}(?=$|\\s|[.,;:!?)}\\]])`
    );
    quantityPatterns.set(unit, pattern);
  }
  return pattern;
}

/** Parse a quantity only when it appears at the start of a card and is followed by its unit. */
export function parseLeadingQuantity(text: string, configuredUnit: string): Rational | null {
  const unit = configuredUnit.trim();
  if (!unit) return null;

  const pattern = getQuantityPattern(unit);
  const match = pattern.exec(text);

  if (!match) return null;

  if (match[1] !== undefined) {
    const whole = parseInteger(match[1]);
    const numerator = Number(unquote(match[2]));
    const denominator = Number(unquote(match[3]));
    const fraction = makeRational(numerator, denominator);

    return whole && fraction ? addRationals(whole, fraction) : null;
  }

  if (match[4] !== undefined) {
    return makeRational(Number(unquote(match[4])), Number(unquote(match[5])));
  }

  return parseDecimal(match[6]);
}

export function formatRational(value: Rational, format: FractionDisplayFormat = 'mixed'): string {
  const normalized = makeRational(value.numerator, value.denominator);
  if (!normalized) return '';

  const { numerator, denominator } = normalized;
  if (denominator === 1) return String(numerator);

  if (format === 'improper') {
    return `${numerator}/${denominator}`;
  }

  const sign = numerator < 0 ? '-' : '';
  const magnitude = Math.abs(numerator);
  const whole = Math.floor(magnitude / denominator);
  const remainder = magnitude % denominator;
  return whole === 0
    ? `${sign}${remainder}/${denominator}`
    : `${sign}${whole} ${remainder}/${denominator}`;
}
