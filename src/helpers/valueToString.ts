import { isPlainObject } from 'is-plain-object';
import { TFile, moment } from 'obsidian';
import { getAPI } from 'obsidian-dataview';
import { StateManager } from 'src/StateManager';

function getDate(v: any) {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const d = moment(v);
    if (d.isValid()) {
      return d;
    }
  }
  if (moment.isMoment(v)) return v;
  if (v instanceof Date) return moment(v);
  const dv = getAPI();
  if (dv?.value.isDate(v)) return moment(v.ts);
  return null;
}

/**
 * A value as text, for searching and sorting: a date in the board's date format
 * (with the time when it has one), a note as its path, a list as its items.
 */
export function anyToString(v: any, stateManager: StateManager): string {
  if (isPlainObject(v) && v.value) v = v.value;
  const date = getDate(v);
  if (date) {
    return date.format(
      stateManager.getSetting(date.hours() === 0 ? 'date-format' : 'date-time-display-format')
    );
  }
  if (typeof v === 'string') return v;
  if (v instanceof TFile) return v.path;
  if (Array.isArray(v)) {
    return v.map((v2) => anyToString(v2, stateManager)).join(' ');
  }
  if (v.rrule) return v.toText();
  const dv = getAPI();
  if (dv) return dv.value.toString(v);
  return `${v}`;
}
