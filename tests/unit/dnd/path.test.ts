import {
  SiblingDirection,
  areSiblings,
  getSiblingDirection,
  isNextSibling,
  isSamePath,
} from 'src/dnd/util/path';
import { describe, expect, it } from 'vitest';

// Paths index into the board: [lane] for a lane, [lane, card] for a card.

describe('isSamePath', () => {
  it('matches only identical paths', () => {
    expect(isSamePath([1, 2], [1, 2])).toBe(true);
    expect(isSamePath([], [])).toBe(true);
    expect(isSamePath([1, 2], [1, 3])).toBe(false);
    expect(isSamePath([1], [1, 0])).toBe(false);
  });
});

describe('areSiblings', () => {
  it('is true for different positions under the same parent', () => {
    expect(areSiblings([0, 1], [0, 3])).toBe(true);
    expect(areSiblings([0], [4])).toBe(true);
  });

  it('is false for the same position', () => {
    expect(areSiblings([0, 1], [0, 1])).toBe(false);
  });

  it('is false across parents or depths', () => {
    expect(areSiblings([0, 1], [1, 1])).toBe(false);
    expect(areSiblings([0, 1], [0])).toBe(false);
  });
});

describe('isNextSibling', () => {
  it('is true only for the position right after the source', () => {
    expect(isNextSibling([0, 1], [0, 2])).toBe(true);
    expect(isNextSibling([0, 1], [0, 3])).toBe(false);
    expect(isNextSibling([0, 1], [0, 0])).toBe(false);
    expect(isNextSibling([0, 1], [1, 2])).toBe(false);
    expect(isNextSibling([2], [3])).toBe(true);
  });
});

describe('getSiblingDirection', () => {
  it('says where the second path is relative to the first', () => {
    expect(getSiblingDirection([0, 1], [0, 1])).toBe(SiblingDirection.Self);
    expect(getSiblingDirection([0, 1], [0, 3])).toBe(SiblingDirection.After);
    expect(getSiblingDirection([0, 3], [0, 1])).toBe(SiblingDirection.Before);
    expect(getSiblingDirection([0, 1], [1, 1])).toBe(SiblingDirection.NotSiblings);
    expect(getSiblingDirection([0, 1], [0])).toBe(SiblingDirection.NotSiblings);
  });
});
