import type { EntityInstance } from '../types';
import { computeDragDelta } from '../canvas/viewportMath';
import { cloneEntityTree, type CloneEntityTreeResult } from './prefabUtils';

/** Entities whose parent is not part of the pasted set. */
export function getPastedRoots(entities: EntityInstance[]): EntityInstance[] {
  const uids = new Set(entities.map(e => e.editorEntityUID));
  return entities.filter(e => !e.editorParentEntity || !uids.has(e.editorParentEntity));
}

/**
 * Clones pasted entities so the center of their roots lands on `target`.
 * Uses the same center as the move gizmo, and the same rounding and snapping as dragging the selection.
 * Returns null when the set has no root.
 */
export function clonePastedEntitiesAt(
  entities: EntityInstance[],
  target: { x: number; y: number },
  existingEntities: EntityInstance[],
  snapToGrid: boolean,
  gridSize: number,
): CloneEntityTreeResult | null {
  const roots = getPastedRoots(entities);
  if (roots.length === 0) return null;
  const center = {
    x: roots.reduce((sum, e) => sum + e.position.x, 0) / roots.length,
    y: roots.reduce((sum, e) => sum + e.position.y, 0) / roots.length,
  };
  const positionOffset = computeDragDelta(
    roots[0].position,
    { x: target.x - center.x, y: target.y - center.y },
    'free',
    snapToGrid,
    gridSize,
  );
  return cloneEntityTree(entities, existingEntities, { positionOffset });
}
