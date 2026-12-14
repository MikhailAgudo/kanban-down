import { Item } from 'src/components/types';
import { formatRational } from 'src/helpers/rational';
import { sumLaneQuantities } from 'src/models/laneTotals';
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
