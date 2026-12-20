import { Item } from 'src/components/types';
import { formatRational } from 'src/helpers/rational';
import {
  parseQuantityUnits,
  sumLaneQuantities,
  sumLaneQuantitiesByUnit,
} from 'src/models/laneTotals';
import { describe, expect, it } from 'vitest';

function card(titleRaw: string, checked = false): Item {
  return { data: { titleRaw, checked } } as Item;
}

const total = (items: Item[], unit = 'lb') => {
  const sum = sumLaneQuantities(items, unit);
  return sum ? formatRational(sum, 'mixed') : null;
};

describe('sumLaneQuantities', () => {
  it('adds every card that starts with a quantity in the unit', () => {
    expect(total([card('2 lb rope'), card('1 1/2 lb rations'), card('1/4 lb salt')])).toBe('3 3/4');
  });

  it('ignores cards without a leading quantity in the unit', () => {
    expect(total([card('2 lb rope'), card('Torch'), card('Map, 1 lb'), card('3 kg anvil')])).toBe(
      '2'
    );
  });

  it('counts checked cards too', () => {
    expect(total([card('2 lb rope', true), card('1 lb oil', false)])).toBe('3');
  });

  it('adds decimals exactly, without floating-point drift', () => {
    // 0.1 + 0.2 is 0.30000000000000004 in floating point.
    expect(
      formatRational(sumLaneQuantities([card('0.1 lb'), card('0.2 lb')], 'lb')!, 'improper')
    ).toBe('3/10');
  });

  it('is disabled when the unit is blank', () => {
    expect(sumLaneQuantities([card('2 lb rope')], '')).toBeNull();
    expect(sumLaneQuantities([card('2 lb rope')], '   ')).toBeNull();
  });

  it('keeps counting the other cards when one card has an invalid quantity', () => {
    expect(total([card('1/0 lb broken'), card('2 lb rope')])).toBe('2');
  });

  it('still shows a total, close to the true sum, when exact arithmetic would overflow', () => {
    // Denominators that share no factors make the exact common denominator
    // grow past Number.MAX_SAFE_INTEGER.
    const primes = [3, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59];
    const items = primes.map((p) => card(`1/${p} lb`));
    const expected = primes.reduce((sum, p) => sum + 1 / p, 0);

    const sum = sumLaneQuantities(items, 'lb');

    expect(sum).not.toBeNull();
    expect(sum!.numerator / sum!.denominator).toBeCloseTo(expected, 5);
  });
});

describe('parseQuantityUnits', () => {
  it('splits a comma-separated list, trimming and dropping blanks and repeats', () => {
    expect(parseQuantityUnits(' st, gp ,sp,, cp, gp ')).toEqual(['st', 'gp', 'sp', 'cp']);
  });

  it('keeps a single unit, including one with a space in it', () => {
    expect(parseQuantityUnits('lb')).toEqual(['lb']);
    expect(parseQuantityUnits('fl oz')).toEqual(['fl oz']);
  });

  it('returns nothing for a blank or missing setting', () => {
    expect(parseQuantityUnits('')).toEqual([]);
    expect(parseQuantityUnits(' , ')).toEqual([]);
    expect(parseQuantityUnits(undefined)).toEqual([]);
  });
});

describe('sumLaneQuantitiesByUnit', () => {
  const units = ['st', 'gp', 'sp', 'cp', 'ep'];
  const totals = (items: Item[], u = units) =>
    sumLaneQuantitiesByUnit(items, u).map(
      ({ unit, total }) => `${formatRational(total, 'mixed')} ${unit}`
    );

  it('totals each unit separately, in the order the units are listed', () => {
    expect(
      totals([
        card('5 sp from the guard'),
        card('40 gp'),
        card('3 sp'),
        card('15 cp'),
        card('2 gp'),
      ])
    ).toEqual(['42 gp', '8 sp', '15 cp']);
  });

  it('only shows the units this lane uses', () => {
    expect(totals([card('1 1/2 st rope'), card('2 st tent'), card('Torch')])).toEqual(['3 1/2 st']);
  });

  it('returns nothing when no card uses a listed unit', () => {
    expect(totals([card('Torch'), card('3 kg anvil')])).toEqual([]);
    expect(totals([card('2 st rope')], [])).toEqual([]);
  });

  it('does not count a card toward a unit that only shares its first letters', () => {
    expect(totals([card('2 st rope')], ['s'])).toEqual([]);
  });
});
