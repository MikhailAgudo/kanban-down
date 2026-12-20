import { Content, Parent } from 'mdast';
import { Node, Point } from 'unist';

export interface ContentBoundary {
  start: number;
  end: number;
}

function offsetOf(point: Point | undefined) {
  // Nodes parsed from Markdown always have a position.
  if (point?.offset === undefined) throw new Error('A parsed Markdown node has no position.');
  return point.offset;
}

/** Where a parsed node starts in the Markdown it was parsed from. */
export const startOffset = (node: Node) => offsetOf(node.position?.start);

/** Where a parsed node ends in the Markdown it was parsed from. */
export const endOffset = (node: Node) => offsetOf(node.position?.end);

export function getNodeContentBoundary(node: Parent): ContentBoundary | null {
  if (node.children.length === 0) return null;
  const first = node.children[0];
  const last = node.children.length - 1;

  if ((node.children[last] as Node).type === 'blockid') {
    if (last === 0) {
      return { start: startOffset(first), end: startOffset(first) };
    }

    return { start: startOffset(first), end: endOffset(node.children[last - 1]) };
  }

  return { start: startOffset(first), end: endOffset(node.children[last]) };
}

export function getStringFromBoundary(md: string, boundary: ContentBoundary | null) {
  if (!boundary) return '';

  return md.slice(boundary.start, boundary.end);
}

export function getPrevSibling(children: Content[], currentIndex: number) {
  if (currentIndex <= 0) return null;
  return children[currentIndex - 1];
}

export function getNextOfType(
  children: Content[],
  currentIndex: number,
  type: string,
  shouldContinue: (child: Content) => boolean = () => true
) {
  for (let i = currentIndex + 1, len = children.length; i < len; i++) {
    const child = children[i];

    if (type === child.type) {
      return child;
    }

    if (!shouldContinue(child)) {
      return null;
    }
  }

  return null;
}
