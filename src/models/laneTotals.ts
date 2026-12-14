import { Item } from 'src/components/types';
import {
  Rational,
  addRationals,
  parseLeadingQuantity,
  rationalFromNumber,
  rationalToNumber,
} from 'src/helpers/rational';

/** Sum quantities from active lane cards, regardless of their checked state. */
export function sumLaneQuantities(items: readonly Item[], unit: string): Rational | null {
  if (!unit.trim()) return null;

  let total: Rational | null = null;
  // Once an exact sum would overflow, keep adding as a plain number instead of dropping the total.
  let approximateTotal: number | null = null;

  for (const item of items) {
    const quantity = parseLeadingQuantity(item.data.titleRaw, unit);
    if (!quantity) continue;

    if (approximateTotal !== null) {
      approximateTotal += rationalToNumber(quantity);
      continue;
    }

    if (!total) {
      total = quantity;
      continue;
    }

    const exactTotal = addRationals(total, quantity);
    if (exactTotal) {
      total = exactTotal;
    } else {
      approximateTotal = rationalToNumber(total) + rationalToNumber(quantity);
    }
  }

  return approximateTotal === null ? total : rationalFromNumber(approximateTotal);
}
