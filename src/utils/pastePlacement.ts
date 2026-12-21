import type { EntityInstance } from '../types';
import { computeDragDelta } from '../canvas/viewportMath';
import { cloneEntityTree, type CloneEntityTreeResult } from './prefabUtils';

type Point = { x: number; y: number };

/** Entities whose parent is not part of the pasted set. */
export function getPastedRoots(entities: EntityInstance[]): EntityInstance[] {
  const uids = new Set(entities.map(e => e.editorEntityUID));
  return entities.filter(e => !e.editorParentEntity || !uids.has(e.editorParentEntity));
}

function getRootsCenter(roots: EntityInstance[]): Point {
  return {
    x: roots.reduce((sum, e) => sum + e.position.x, 0) / roots.length,
    y: roots.reduce((sum, e) => sum + e.position.y, 0) / roots.length,
  };
}

/**
 * The offset that moves the center of the roots onto `target`.
 * Uses the same center as the move gizmo, and the same rounding and snapping as dragging the selection.
 */
function getPasteOffset(
  anchor: Point,
  center: Point,
  target: Point,
  snapToGrid: boolean,
  gridSize: number,
): Point {
  return computeDragDelta(
    anchor,
    { x: target.x - center.x, y: target.y - center.y },
    'free',
    snapToGrid,
    gridSize,
  );
}

/**
 * Clones pasted entities so the center of their roots lands on `target`.
 * Returns null when the set has no root.
 */
export function clonePastedEntitiesAt(
  entities: EntityInstance[],
  target: Point,
  existingEntities: EntityInstance[],
  snapToGrid: boolean,
  gridSize: number,
): CloneEntityTreeResult | null {
  const roots = getPastedRoots(entities);
  if (roots.length === 0) return null;
  const offset = getPasteOffset(roots[0].position, getRootsCenter(roots), target, snapToGrid, gridSize);
  return cloneEntityTree(entities, existingEntities, { positionOffset: offset, keepUnusedUids: true });
}

/** A held paste cloned once, so following the cursor only shifts it. */
export interface PastePreview {
  entities: EntityInstance[];
  anchor: Point;
  center: Point;
}

export function createPastePreview(entities: EntityInstance[]): PastePreview | null {
  const roots = getPastedRoots(entities);
  if (roots.length === 0) return null;
  return {
    entities: cloneEntityTree(entities, []).newClonedEntities,
    anchor: { x: roots[0].position.x, y: roots[0].position.y },
    center: getRootsCenter(roots),
  };
}

/**
 * The preview entities at `target`, where clonePastedEntitiesAt would place them.
 * Moving every entity by the roots' offset matches cloning: children follow their parent's translation.
 */
export function placePastePreview(
  preview: PastePreview,
  target: Point,
  snapToGrid: boolean,
  gridSize: number,
): EntityInstance[] {
  const offset = getPasteOffset(preview.anchor, preview.center, target, snapToGrid, gridSize);
  return preview.entities.map(e => ({
    ...e,
    position: { ...e.position, x: e.position.x + offset.x, y: e.position.y + offset.y },
  }));
}
