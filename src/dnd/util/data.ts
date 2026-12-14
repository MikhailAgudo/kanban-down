import update, { Spec } from 'immutability-helper';
import { isPlainObject } from 'is-plain-object';

import { Nestable, Path } from '../types';
import { SiblingDirection, getSiblingDirection } from './path';

function cloneMutationValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(cloneMutationValue);
  }

  if (isPlainObject(value)) {
    const clone: Record<string, unknown> = {};
    const objectValue = value as Record<string, unknown>;

    for (const key of Object.keys(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }

      Object.defineProperty(clone, key, {
        configurable: true,
        enumerable: true,
        value: cloneMutationValue(objectValue[key]),
        writable: true,
      });
    }

    return clone;
  }

  return value;
}

function mergeMutationValues(
  target: Record<string, unknown>,
  source: Record<string, unknown>
): Record<string, unknown> {
  const merged = cloneMutationValue(target) as Record<string, unknown>;

  for (const key of Object.keys(source)) {
    if (
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype' ||
      (key in target && !Object.prototype.hasOwnProperty.call(target, key))
    ) {
      continue;
    }

    const targetValue = target[key];
    const sourceValue = source[key];
    let mergedValue: unknown;

    if (Array.isArray(targetValue) && Array.isArray(sourceValue)) {
      mergedValue = [...targetValue, ...sourceValue].map(cloneMutationValue);
    } else if (isPlainObject(targetValue) && isPlainObject(sourceValue)) {
      mergedValue = mergeMutationValues(
        targetValue as Record<string, unknown>,
        sourceValue as Record<string, unknown>
      );
    } else {
      mergedValue = cloneMutationValue(sourceValue);
    }

    Object.defineProperty(merged, key, {
      configurable: true,
      enumerable: true,
      value: mergedValue,
      writable: true,
    });
  }

  return merged;
}

export function getEntityFromPath(root: Nestable, path: Path): Nestable {
  const step = path.length ? path[0] : null;

  if (step !== null && root.children && root.children[step]) {
    return getEntityFromPath(root.children[step], path.slice(1));
  }

  return root;
}

export function buildUpdateMutation(path: Path, mutation: Spec<Nestable>) {
  let pathedMutation: Spec<Nestable> = mutation;

  for (let i = path.length - 1; i >= 0; i--) {
    pathedMutation = {
      children: {
        [path[i]]: pathedMutation,
      },
    };
  }

  return pathedMutation;
}

export function buildUpdateParentMutation(path: Path, mutation: Spec<Nestable>) {
  let pathedMutation: Spec<Nestable> = mutation;

  for (let i = path.length - 2; i >= 0; i--) {
    pathedMutation = {
      children: {
        [path[i]]: pathedMutation,
      },
    };
  }

  return pathedMutation;
}

export function buildRemoveMutation(path: Path, replacement?: Nestable) {
  const val: Spec<any, any> = replacement ? [path.last(), 1, replacement] : [path.last(), 1];
  return buildUpdateParentMutation(path, {
    children: {
      $splice: [val],
    },
  });
}

export function buildInsertMutation(
  destination: Path,
  entities: Nestable[],
  destinationModifier: number = 0
) {
  return buildUpdateParentMutation(destination, {
    children: {
      $splice: [[destination.last() + destinationModifier, 0, ...entities]],
    },
  });
}

export function buildAppendMutation(destination: Path, entities: Nestable[]) {
  return buildUpdateParentMutation(destination, {
    children: {
      $push: entities,
    },
  });
}

export function buildPrependMutation(destination: Path, entities: Nestable[]) {
  return buildUpdateParentMutation(destination, {
    children: {
      $unshift: entities,
    },
  });
}

export function moveEntity(
  root: Nestable,
  source: Path,
  destination: Path,
  transform?: (entity: Nestable) => Nestable | Nestable[],
  replace?: (entity: Nestable) => Nestable
) {
  const entity = transform
    ? transform(getEntityFromPath(root, source))
    : getEntityFromPath(root, source);
  const siblingDirection = getSiblingDirection(source, destination);
  const replacement = replace?.(getEntityFromPath(root, source));

  // Removing the source shifts later siblings up by one, unless a replacement
  // takes its place and the list keeps its length.
  const destinationModifier = siblingDirection === SiblingDirection.After && !replacement ? -1 : 0;

  const removeMutation = buildRemoveMutation(source, replacement);
  const insertMutation = buildInsertMutation(
    destination,
    Array.isArray(entity) ? entity : [entity],
    destinationModifier
  );

  const mutation = mergeMutationValues(
    removeMutation as unknown as Record<string, unknown>,
    insertMutation as unknown as Record<string, unknown>
  ) as unknown as Spec<Nestable>;

  const newBoard = update(root, mutation);

  return newBoard;
}

export function removeEntity(root: Nestable, target: Path, replacement?: Nestable) {
  return update(root, buildRemoveMutation(target, replacement));
}

export function insertEntity(root: Nestable, destination: Path, entities: Nestable[]) {
  return update(root, buildInsertMutation(destination, entities));
}

export function appendEntities(root: Nestable, destination: Path, entities: Nestable[]) {
  return update(root, buildAppendMutation(destination, entities));
}

export function prependEntities(root: Nestable, destination: Path, entities: Nestable[]) {
  return update(root, buildPrependMutation(destination, entities));
}

export function updateEntity(root: Nestable, path: Path, mutation: Spec<Nestable>) {
  return update(root, buildUpdateMutation(path, mutation));
}

export function updateParentEntity(root: Nestable, path: Path, mutation: Spec<Nestable>) {
  return update(root, buildUpdateParentMutation(path, mutation));
}
