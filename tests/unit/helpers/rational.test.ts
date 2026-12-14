import { Rational, addRationals, formatRational, parseLeadingQuantity } from 'src/helpers/rational';
import { describe, expect, it } from 'vitest';

/** Writes a rational as "n/d" so expectations read like the fractions they describe. */
const fraction = (value: Rational | null) =>
  value ? `${value.numerator}/${value.denominator}` : null;

describe('parseLeadingQuantity', () => {
  describe('accepted quantity forms', () => {
    it.each([
      ['whole number', '3 lb rope', '3/1'],
      ['decimal', '1.5 lb rations', '3/2'],
      ['decimal with trailing zero', '2.50 lb oil', '5/2'],
      ['simple fraction', '1/2 lb salt', '1/2'],
      ['improper fraction', '7/2 lb flour', '7/2'],
      ['mixed number', '1 1/2 lb rope', '3/2'],
      ['zero', '0 lb empty sack', '0/1'],
      ['quantity written as inline code', '`3` lb rope', '3/1'],
    ])('%s: %s', (_label, title, expected) => {
      expect(fraction(parseLeadingQuantity(title, 'lb'))).toBe(expected);
    });

    it('reduces fractions to lowest terms', () => {
      expect(fraction(parseLeadingQuantity('4/8 lb', 'lb'))).toBe('1/2');
      expect(fraction(parseLeadingQuantity('2 2/4 lb', 'lb'))).toBe('5/2');
    });

    it('allows leading whitespace and no space before the unit', () => {
      expect(fraction(parseLeadingQuantity('   3 lb', 'lb'))).toBe('3/1');
      expect(fraction(parseLeadingQuantity('3lb', 'lb'))).toBe('3/1');
    });

    it('accepts the unit at the end of the card or before punctuation', () => {
      expect(fraction(parseLeadingQuantity('3 lb', 'lb'))).toBe('3/1');
      expect(fraction(parseLeadingQuantity('3 lb, rope', 'lb'))).toBe('3/1');
      expect(fraction(parseLeadingQuantity('3 lb.', 'lb'))).toBe('3/1');
      expect(fraction(parseLeadingQuantity('3 lb)', 'lb'))).toBe('3/1');
    });

    it('reads the quantity from the first line of a multi-line card', () => {
      expect(fraction(parseLeadingQuantity('2 lb rope\nfor climbing', 'lb'))).toBe('2/1');
    });

    it('trims the configured unit', () => {
      expect(fraction(parseLeadingQuantity('3 lb rope', '  lb  '))).toBe('3/1');
    });
  });

  describe('cards that must not count', () => {
    it.each([
      ['quantity later in the card', 'Rope, 3 lb'],
      ['no unit after the quantity', '3 ropes'],
      ['a different unit', '3 kg rope'],
      ['the unit is only the start of a longer word', '2 lbsomething'],
      ['no quantity at all', 'lb rope'],
      ['empty card', ''],
      ['zero denominator', '1/0 lb'],
    ])('%s: %j', (_label, title) => {
      expect(parseLeadingQuantity(title, 'lb')).toBeNull();
    });

    it('does not treat a unit as a prefix of a word', () => {
      // With unit "g", "2 gold coins" is two gold coins, not two grams.
      expect(parseLeadingQuantity('2 gold coins', 'g')).toBeNull();
      expect(fraction(parseLeadingQuantity('2 g gold dust', 'g'))).toBe('2/1');
    });

    it('returns null when no unit is configured', () => {
      expect(parseLeadingQuantity('3 lb', '')).toBeNull();
      expect(parseLeadingQuantity('3 lb', '   ')).toBeNull();
    });
  });

  it('reads each unit right when several units are used in turn', () => {
    expect(fraction(parseLeadingQuantity('2 lb rope', 'lb'))).toBe('2/1');
    expect(parseLeadingQuantity('2 lb rope', 'kg')).toBeNull();
    expect(fraction(parseLeadingQuantity('3 kg tent', 'kg'))).toBe('3/1');
    expect(parseLeadingQuantity('3 kg tent', 'lb')).toBeNull();
  });

  it('treats regular-expression characters in the unit literally', () => {
    expect(fraction(parseLeadingQuantity('3 c.p. coins', 'c.p.'))).toBe('3/1');
    expect(parseLeadingQuantity('3 cxpx coins', 'c.p.')).toBeNull();
    expect(fraction(parseLeadingQuantity('5 $', '$'))).toBe('5/1');
    expect(fraction(parseLeadingQuantity('2 (oz)', '(oz)'))).toBe('2/1');
  });

  it('still parses a decimal with many places instead of dropping the card', () => {
    // 17 decimal places don't fit an exact integer numerator.
    const value = parseLeadingQuantity('0.12345678901234567 lb', 'lb');
    expect(value).not.toBeNull();
    expect(value!.numerator / value!.denominator).toBeCloseTo(0.123456789, 6);
  });
});

describe('addRationals', () => {
  it('adds exactly and reduces the result', () => {
    expect(
      fraction(addRationals({ numerator: 1, denominator: 6 }, { numerator: 1, denominator: 3 }))
    ).toBe('1/2');
    expect(
      fraction(addRationals({ numerator: 1, denominator: 10 }, { numerator: 2, denominator: 10 }))
    ).toBe('3/10');
    expect(
      fraction(addRationals({ numerator: 3, denominator: 4 }, { numerator: 1, denominator: 4 }))
    ).toBe('1/1');
  });

  it('returns null rather than an inexact result when integers would overflow', () => {
    const huge = { numerator: Number.MAX_SAFE_INTEGER, denominator: 1 };
    expect(addRationals(huge, huge)).toBeNull();
  });
});

describe('formatRational', () => {
  it.each([
    [{ numerator: 7, denominator: 2 }, 'mixed', '3 1/2'],
    [{ numerator: 7, denominator: 2 }, 'improper', '7/2'],
    [{ numerator: 1, denominator: 2 }, 'mixed', '1/2'],
    [{ numerator: 1, denominator: 2 }, 'improper', '1/2'],
    [{ numerator: 4, denominator: 1 }, 'mixed', '4'],
    [{ numerator: 4, denominator: 1 }, 'improper', '4'],
    [{ numerator: 0, denominator: 1 }, 'mixed', '0'],
    [{ numerator: 6, denominator: 4 }, 'mixed', '1 1/2'],
    [{ numerator: 6, denominator: 4 }, 'improper', '3/2'],
    [{ numerator: 8, denominator: 4 }, 'mixed', '2'],
    [{ numerator: -7, denominator: 2 }, 'mixed', '-3 1/2'],
    [{ numerator: -1, denominator: 2 }, 'mixed', '-1/2'],
    [{ numerator: -7, denominator: 2 }, 'improper', '-7/2'],
  ] as const)('%o as %s is %j', (value, format, expected) => {
    expect(formatRational(value, format)).toBe(expected);
  });

  it('uses mixed numbers by default', () => {
    expect(formatRational({ numerator: 7, denominator: 2 })).toBe('3 1/2');
  });

  it('returns an empty string for an invalid value instead of throwing', () => {
    expect(formatRational({ numerator: 1, denominator: 0 })).toBe('');
  });
});
