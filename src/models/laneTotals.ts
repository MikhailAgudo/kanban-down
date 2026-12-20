import { Item } from 'src/components/types';
import {
  Rational,
  addRationals,
  parseLeadingQuantity,
  rationalFromNumber,
  rationalToNumber,
} from 'src/helpers/rational';

/** Split the unit setting ("st, gp, sp") into distinct units, in the order typed. */
export function parseQuantityUnits(setting: string | undefined | null): string[] {
  if (!setting) return [];
  const units: string[] = [];
  for (const part of setting.split(',')) {
    const unit = part.trim();
    if (unit && !units.includes(unit)) units.push(unit);
  }
  return units;
}

export interface LaneUnitTotal {
  unit: string;
  total: Rational;
}

/**
 * Total each configured unit separately, keeping only the units this lane's cards use.
 * Each card counts toward at most one unit: the first one in the list it starts with.
 */
export function sumLaneQuantitiesByUnit(
  items: readonly Item[],
  units: readonly string[]
): LaneUnitTotal[] {
  if (!units.length) return [];

  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const unit = units.find((u) => parseLeadingQuantity(item.data.titleRaw, u));
    if (!unit) continue;
    const group = groups.get(unit);
    if (group) group.push(item);
    else groups.set(unit, [item]);
  }

  const totals: LaneUnitTotal[] = [];
  for (const unit of units) {
    const group = groups.get(unit);
    const total = group ? sumLaneQuantities(group, unit) : null;
    if (total) totals.push({ unit, total });
  }
  return totals;
}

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
