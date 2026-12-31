/* eslint react-hooks/immutability: off, react-hooks/preserve-manual-memoization: off */
import { useCallback, useEffect } from "react";
import * as PIXI from "pixi.js";
import { isPlacing, useSceneStore } from "../store/sceneStore";
import { getShownCharacterPath, stepShownHistory } from "../store/workspaceTabs";
import {
  getAllDescendantUIDs,
  type WorldTransformPatch,
} from "../utils/sceneHierarchy";
import {
  calculateSceneBounds,
  clamp01,
  computeDragDelta,
  computeSceneMinZoom,
  DEFAULT_VIEWPORT_ZOOM,
  getSelectionMode,
  isBoundsInMarquee,
  resolveMarqueeSelection,
  screenToWorld,
  transformBounds,
} from "./viewportMath";
import type {
  AxisConstraint,
  LiveUpdate,
  SelectionMode,
  ViewportRefs,
} from "./viewportTypes";
import { transformEventBus } from "../store/TransformEventBus";

type UseViewportInteractionsParams = {
  refs: ViewportRefs;
  appReadyRevision?: number;
  setCamera: (patch: Partial<{ x: number; y: number; zoom: number }>) => void;
  addEntity: (templateName: string, x: number, y: number) => void;
  updateWorldTransform: (
    patches: WorldTransformPatch[],
    preservePatchedTransforms?: boolean,
  ) => void;
  setParallaxOriginNormalized: (origin: { x: number; y: number }) => void;
};

/** Screen-space movement (px) that turns a press into a marquee drag. */
const MARQUEE_DRAG_THRESHOLD_PX = 4;

/**
 * Plain click on an entity (resolved on release): makes it the only selected
 * entity, collapsing a multi-selection; two clicks within 350ms scroll the
 * Hierarchy to it.
 */
function clickEntity(
  refs: ViewportRefs,
  uid: string,
  selectedUIDs: readonly string[],
) {
  const store = useSceneStore.getState();
  const now = Date.now();
  const lastClick = refs.lastSceneEntityClickRef.current;
  if (lastClick && lastClick.uid === uid && now - lastClick.time <= 350) {
    store.scrollHierarchyToEntity(uid);
    refs.lastSceneEntityClickRef.current = null;
  } else {
    refs.lastSceneEntityClickRef.current = { uid, time: now };
  }

  if (selectedUIDs.length !== 1 || selectedUIDs[0] !== uid) {
    store.selectEntity(uid);
  }
}

/**
 * Applies a resolved click on an entity: replace = plain click, add = toggle
 * (Ctrl/Cmd/Shift), subtract = remove from the selection (Alt).
 */
function applyEntityClick(refs: ViewportRefs, uid: string, mode: SelectionMode) {
  const store = useSceneStore.getState();
  if (mode === "add") {
    store.toggleSelection(uid);
  } else if (mode === "subtract") {
    if (store.selectedUIDs.includes(uid)) {
      store.setSelection(store.selectedUIDs.filter((suid) => suid !== uid));
    }
  } else {
    clickEntity(refs, uid, store.selectedUIDs);
  }
}

/** Drops a rotation prepared by a rotate-tool press before anything moved. */
function cancelPreparedRotation(refs: ViewportRefs) {
  refs.isRotatingRef.current = false;
  refs.hasDraggedRef.current = false;
  refs.rotateStartDataRef.current.clear();
  refs.dragStartVerticesRef.current.clear();
  refs.dragStartBoundsRef.current.clear();
}

// Text fields and dialogs own their Escape key.
const ESCAPE_OWNER_SELECTOR =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [aria-modal="true"]';

/** Placing a template, prefab, or held paste: a left press only places, it never selects. */
function isPlacingNow(): boolean {
  return isPlacing(useSceneStore.getState());
}

/**
 * A mouse gesture that has not changed the selection yet, or is moving it.
 * Editing the selection meanwhile (Delete, cut, paste) would act on what the gesture is about to replace.
 */
export function hasSelectionGestureInProgress(refs: ViewportRefs): boolean {
  return Boolean(
    refs.isDraggingEntityRef.current ||
    refs.isRotatingRef.current ||
    refs.isMarqueeRef.current ||
    refs.pendingEntityPressRef.current,
  );
}

/**
 * Cancels an unresolved entity press or an in-progress marquee without
 * changing the selection (Escape, window blur, or a lost mouseup).
 * @returns whether there was anything to cancel.
 */
function cancelSelectionGesture(refs: ViewportRefs): boolean {
  const pending = refs.pendingEntityPressRef.current;
  const wasMarquee = refs.isMarqueeRef.current;
  if (!pending && !wasMarquee) return false;

  refs.pendingEntityPressRef.current = null;
  if (pending?.rotates) cancelPreparedRotation(refs);
  if (wasMarquee) {
    refs.isMarqueeRef.current = false;
    refs.marqueeModeRef.current = "replace";
    refs.marqueeOriginUidRef.current = null;
    refs.marqueeGraphicsRef.current?.clear();
  }
  // A following click on the viewport must not clear the selection.
  refs.entityClickHandledRef.current = false;
  refs.marqueeJustCompletedRef.current = true;
  return true;
}

/** Press-time modifiers win; otherwise use those held at release. */
function combineSelectionModes(
  pressMode: SelectionMode,
  releaseMode: SelectionMode,
): SelectionMode {
  return pressMode !== "replace" ? pressMode : releaseMode;
}

export function useViewportInteractions({
  refs,
  appReadyRevision,
  setCamera,
  addEntity,
  updateWorldTransform,
  setParallaxOriginNormalized,
}: UseViewportInteractionsParams) {
  const scheduleLiveUpdates = useCallback(
    (updates: LiveUpdate[]) => {
      refs.pendingLiveUpdatesRef.current = updates;
      refs.latestDragUpdatesRef.current = updates;
      if (refs.liveFrameRef.current !== null) return;

      refs.liveFrameRef.current = requestAnimationFrame(() => {
        refs.liveFrameRef.current = null;
        const pending = refs.pendingLiveUpdatesRef.current;
        refs.pendingLiveUpdatesRef.current = null;
        if (pending && pending.length > 0) {
          // Chỉ emit event để Inspector/UI update, thay vì bắt toàn bộ ứng dụng re-render qua Zustand
          transformEventBus.emit(pending);
        }
      });
    },
    [refs],
  );

  const flushLiveUpdates = useCallback(() => {
    if (refs.liveFrameRef.current !== null) {
      cancelAnimationFrame(refs.liveFrameRef.current);
      refs.liveFrameRef.current = null;
    }

    const pending = refs.pendingLiveUpdatesRef.current;
    refs.pendingLiveUpdatesRef.current = null;
    if (pending && pending.length > 0) {
      transformEventBus.emit(pending);
    }
  }, [refs]);

  const startSelectedDrag = useCallback(
    (constraint: AxisConstraint, worldPos: { x: number; y: number }) => {
      useSceneStore.getState().flushInspectorEdits();
      const store = useSceneStore.getState();
      const { scene: currentScene, selectedUIDs } = store;
      if (selectedUIDs.length === 0) return;

      store.setAxisConstraint(constraint);

      refs.isDraggingEntityRef.current = true;
      refs.hasDraggedRef.current = false;
      refs.dragStartMouseRef.current = worldPos;
      refs.dragStartPositionsRef.current.clear();
      refs.dragPreviewPositionsRef.current.clear();
      refs.dragStartVerticesRef.current.clear();
      refs.dragStartBoundsRef.current.clear();

      const currentEntityByUid = new Map(
        currentScene.entities.map((ent) => [ent.editorEntityUID, ent]),
      );
      const descendants = getAllDescendantUIDs(
        currentScene.entities,
        new Set(selectedUIDs),
      );
      const allDraggedUIDs = new Set([...selectedUIDs, ...descendants]);

      let sumX = 0;
      let sumY = 0;
      let count = 0;
      const selectedUidSet = new Set(selectedUIDs);
      for (const suid of allDraggedUIDs) {
        const ent = currentEntityByUid.get(suid);
        if (ent) {
          refs.dragStartPositionsRef.current.set(suid, {
            x: ent.position.x,
            y: ent.position.y,
          });
          refs.dragPreviewPositionsRef.current.set(suid, {
            x: ent.position.x,
            y: ent.position.y,
          });
          if (selectedUidSet.has(suid) && !ent.hide) {
            sumX += ent.position.x;
            sumY += ent.position.y;
            count++;
          }

          const mesh = refs.spriteMapRef.current.get(suid);
          if (mesh) {
            const verts = mesh.geometry.positions;
            if (verts) {
              refs.dragStartVerticesRef.current.set(
                suid,
                new Float32Array(verts),
              );
            }
          }
          const b = refs.boundsMapRef.current.get(suid);
          if (b) {
            refs.dragStartBoundsRef.current.set(suid, { ...b });
          }
        }
      }
      if (count > 0) {
        refs.dragStartCentroidRef.current = {
          x: sumX / count,
          y: sumY / count,
        };
      }
    },
    [refs],
  );

  const onStartGizmoDrag = useCallback(
    (e: PIXI.FederatedPointerEvent, constraint: AxisConstraint) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      refs.entityClickHandledRef.current = true;
      // The click places; it must not also drag the selection.
      if (isPlacingNow()) return;

      const store = useSceneStore.getState();
      const { camera } = store;
      const rect = (
        refs.appRef.current?.view as HTMLCanvasElement | undefined
      )?.getBoundingClientRect();
      if (!rect) return;
      const worldPos = screenToWorld(e.global.x, e.global.y, camera);
      startSelectedDrag(constraint, worldPos);
    },
    [refs, startSelectedDrag],
  );

  const onEntityPointerDown = useCallback(
    (capturedUID: string, e: PIXI.FederatedPointerEvent) => {
      if (e.button !== 0) return;
      if (isPlacingNow()) {
        // The click places; flagging it keeps onViewportClick from clearing the placed selection.
        refs.entityClickHandledRef.current = true;
        return;
      }
      useSceneStore.getState().flushInspectorEdits();
      const store = useSceneStore.getState();
      const { tool, camera, selectedUIDs } = store;
      if (tool !== "select" && tool !== "move" && tool !== "rotate") return;
      e.stopPropagation();

      const worldPos = screenToWorld(e.global.x, e.global.y, camera);
      const mode = getSelectionMode(e);

      refs.entityClickHandledRef.current = true;

      // A touch tap sends its mouse events only after the finger lifts, starting
      // with a button-less mousemove that would cancel a deferred press.
      if (e.pointerType === "touch") {
        applyEntityClick(refs, capturedUID, mode);
        return;
      }

      // Defer: a release within the drag threshold is a click (resolved on
      // mouseup); moving past it starts a marquee (see onMouseMove), or, for a
      // plain press with the rotate tool, continues the rotation prepared below.
      const rotates = tool === "rotate" && mode === "replace";
      refs.pendingEntityPressRef.current = {
        uid: capturedUID,
        x: e.global.x,
        y: e.global.y,
        mode,
        rotates,
      };
      if (!rotates) return;

      // Rotate tool: select now (keeping a multi-selection that includes the
      // entity) so the rotation covers it.
      if (!selectedUIDs.includes(capturedUID)) {
        store.selectEntity(capturedUID);
      }

      // Re-read selection after potential update
      const refreshedStore = useSceneStore.getState();
      const currentUIDs = refreshedStore.selectedUIDs;
      const currentEntityByUid = new Map(
        refreshedStore.scene.entities.map((ent) => [ent.editorEntityUID, ent]),
      );

      if (tool === "rotate") {
        refs.isRotatingRef.current = true;
        refs.hasDraggedRef.current = false;
        const selectedUIDSet = new Set(currentUIDs);
        const selectedRootUIDs = currentUIDs.filter((uid) => {
          const ent = currentEntityByUid.get(uid);
          if (!ent) return false;

          let parentUid = ent.editorParentEntity;
          while (parentUid) {
            const parent = currentEntityByUid.get(parentUid);
            if (!parent) return true;
            if (selectedUIDSet.has(parent.editorEntityUID)) return false;
            parentUid = parent.editorParentEntity;
          }
          return true;
        });
        if (selectedRootUIDs.length === 0) return;

        const allRotatedUIDs = getAllDescendantUIDs(
          refreshedStore.scene.entities,
          new Set(selectedRootUIDs),
        );
        const pivotPositions = selectedRootUIDs
          .map((suid) => currentEntityByUid.get(suid)?.position)
          .filter(Boolean) as Array<{ x: number; y: number }>;
        if (pivotPositions.length === 0) return;
        const pivotX =
          pivotPositions.reduce((s, p) => s + p.x, 0) / pivotPositions.length;
        const pivotY =
          pivotPositions.reduce((s, p) => s + p.y, 0) / pivotPositions.length;
        refs.rotateStartRef.current = {
          mouseAngle: Math.atan2(worldPos.y - pivotY, worldPos.x - pivotX),
          pivotX,
          pivotY,
        };
        refs.rotateStartDataRef.current.clear();
        refs.dragStartVerticesRef.current.clear();
        refs.dragStartBoundsRef.current.clear();
        for (const suid of allRotatedUIDs) {
          const ent = currentEntityByUid.get(suid);
          if (ent) {
            refs.rotateStartDataRef.current.set(suid, {
              angle: ent.angle,
              x: ent.position.x,
              y: ent.position.y,
            });
            const mesh = refs.spriteMapRef.current.get(suid);
            if (mesh) {
              const verts = mesh.geometry.positions;
              if (verts) {
                refs.dragStartVerticesRef.current.set(
                  suid,
                  new Float32Array(verts),
                );
              }
            }
            const b = refs.boundsMapRef.current.get(suid);
            if (b) {
              refs.dragStartBoundsRef.current.set(suid, { ...b });
            }
          }
        }
      }
    },
    [refs],
  );

  useEffect(() => {
    const canvas = (refs.appRef.current?.canvas ||
      refs.containerRef.current?.querySelector("canvas")) as
      | HTMLCanvasElement
      | undefined;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { camera, clampZoomToScene, scene } = useSceneStore.getState();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const viewportSize = { width: rect.width, height: rect.height };
      const minZoom = clampZoomToScene
        ? computeSceneMinZoom(
            calculateSceneBounds(scene.entities, refs.boundsMapRef.current),
            viewportSize,
          )
        : 0.1;
      const zoomFactor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const newZoom = Math.max(minZoom, Math.min(10, camera.zoom * zoomFactor));
      if (newZoom !== camera.zoom) {
        setCamera({
          zoom: newZoom,
          x: mx - (mx - camera.x) * (newZoom / camera.zoom),
          y: my - (my - camera.y) * (newZoom / camera.zoom),
        });
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) {
        refs.isPanningRef.current = true;
        refs.lastPanPosRef.current = { x: e.clientX, y: e.clientY };
        e.preventDefault();
        return;
      }

      if (e.button === 0) {
        const { tool } = useSceneStore.getState();
        if (tool === "grab") {
          refs.isPanningRef.current = true;
          refs.lastPanPosRef.current = { x: e.clientX, y: e.clientY };
          e.preventDefault();
          return;
        }

        if (isPlacingNow()) {
          // The click places (see onClick): no marquee, and onViewportClick keeps the placed selection.
          refs.entityClickHandledRef.current = true;
          return;
        }

        // entityClickHandledRef is set synchronously by Pixi sprite pointerdown
        // which fires before this native listener
        if (
          (tool === "select" || tool === "move" || tool === "rotate") &&
          !refs.entityClickHandledRef.current
        ) {
          // Mousedown on background — start marquee
          const rect = canvas.getBoundingClientRect();
          refs.isMarqueeRef.current = true;
          refs.marqueeModeRef.current = getSelectionMode(e);
          refs.marqueeOriginUidRef.current = null;
          refs.marqueeStartRef.current = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
          };
        }
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const { camera } = useSceneStore.getState();
      const world = screenToWorld(
        e.clientX - rect.left,
        e.clientY - rect.top,
        camera,
      );
      const isOver =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      refs.placePreviewMouseRef.current = { x: world.x, y: world.y, isOver };

      if (isPlacingNow()) {
        refs.updatePlacePreviewRef.current(world.x, world.y, isOver);
      }

      if (useSceneStore.getState().parallaxPreviewActive) {
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        if (sx >= 0 && sx <= rect.width && sy >= 0 && sy <= rect.height) {
          setParallaxOriginNormalized({
            x: clamp01(sx / Math.max(rect.width, 1)),
            y: clamp01(sy / Math.max(rect.height, 1)),
          });
        }
      }

      if (refs.isPanningRef.current) {
        const dx = e.clientX - refs.lastPanPosRef.current.x;
        const dy = e.clientY - refs.lastPanPosRef.current.y;
        refs.lastPanPosRef.current = { x: e.clientX, y: e.clientY };
        setCamera({ x: camera.x + dx, y: camera.y + dy });
      }

      // Left button no longer held (its mouseup was lost, e.g. released
      // outside the window): drop the gesture instead of dragging a phantom box.
      if ((e.buttons & 1) === 0) {
        cancelSelectionGesture(refs);
      }

      const pendingPress = refs.pendingEntityPressRef.current;
      if (pendingPress && !refs.isMarqueeRef.current) {
        const ex = e.clientX - rect.left;
        const ey = e.clientY - rect.top;
        if (
          Math.abs(ex - pendingPress.x) > MARQUEE_DRAG_THRESHOLD_PX ||
          Math.abs(ey - pendingPress.y) > MARQUEE_DRAG_THRESHOLD_PX
        ) {
          refs.pendingEntityPressRef.current = null;
          if (!pendingPress.rotates) {
            // Press on an entity became a drag: start a marquee from the press point
            refs.entityClickHandledRef.current = false;
            refs.isMarqueeRef.current = true;
            refs.marqueeModeRef.current = pendingPress.mode;
            refs.marqueeOriginUidRef.current = pendingPress.uid;
            refs.marqueeStartRef.current = {
              x: pendingPress.x,
              y: pendingPress.y,
            };
          }
          // Rotate tool: clearing the pending press lets the rotation run below
        }
      }

      if (refs.isMarqueeRef.current) {
        const ex = e.clientX - rect.left;
        const ey = e.clientY - rect.top;
        const { x: sx, y: sy } = refs.marqueeStartRef.current;
        const mg = refs.marqueeGraphicsRef.current;
        if (mg) {
          mg.clear();
          mg.rect(
            Math.min(sx, ex),
            Math.min(sy, ey),
            Math.abs(ex - sx),
            Math.abs(ey - sy),
          );
          mg.fill({ color: 0x4488ff, alpha: 0.08 });
          mg.stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
        }
      }

      if (refs.isDraggingEntityRef.current) {
        const { axisConstraint, snapToGrid, gridSize, selectedUIDs } =
          useSceneStore.getState();
        const rawDx = world.x - refs.dragStartMouseRef.current.x;
        const rawDy = world.y - refs.dragStartMouseRef.current.y;

        const primaryUid = selectedUIDs[0];
        const refPos =
          (primaryUid !== undefined
            ? refs.dragStartPositionsRef.current.get(primaryUid)
            : null) ?? refs.dragStartCentroidRef.current;
        const { x: dx, y: dy } = computeDragDelta(
          refPos,
          { x: rawDx, y: rawDy },
          axisConstraint,
          snapToGrid,
          gridSize,
        );

        if (Math.abs(rawDx) > 0.1 || Math.abs(rawDy) > 0.1) {
          refs.hasDraggedRef.current = true;
        }

        // Direct GPU mesh translation for dragged entities
        for (const [uid, origPos] of refs.dragStartPositionsRef.current) {
          const nextPos = { x: origPos.x + dx, y: origPos.y + dy };
          refs.dragPreviewPositionsRef.current.set(uid, nextPos);
          const mesh = refs.spriteMapRef.current.get(uid);
          const isParallaxMesh = refs.parallaxEntityUIDsRef.current.has(uid);
          if (mesh && !isParallaxMesh) {
            mesh.position.set(nextPos.x, nextPos.y);
          }
          const startBounds = refs.dragStartBoundsRef.current.get(uid);
          if (startBounds && !isParallaxMesh) {
            refs.boundsMapRef.current.set(uid, {
              x: startBounds.x + dx,
              y: startBounds.y + dy,
              width: startBounds.width,
              height: startBounds.height,
            });
          }
        }

        // Direct update Gizmo position in screen space
        const gizmo = refs.moveGizmoContainerRef.current;
        if (gizmo) {
          const screenX =
            camera.x + (refs.dragStartCentroidRef.current.x + dx) * camera.zoom;
          const screenY =
            camera.y + (refs.dragStartCentroidRef.current.y + dy) * camera.zoom;
          gizmo.position.set(screenX, screenY);
        }

        // Direct update Selection Box
        refs.updateSelectionOutlinesRef.current();

        const updates = Array.from(
          refs.dragStartPositionsRef.current.entries(),
        ).map(([uid, orig]) => ({
          uid,
          x: orig.x + dx,
          y: orig.y + dy,
        }));
        scheduleLiveUpdates(updates);
      }

      // A rotation waits until its press moves past the drag threshold
      if (refs.isRotatingRef.current && !refs.pendingEntityPressRef.current) {
        const { pivotX, pivotY, mouseAngle } = refs.rotateStartRef.current;
        const currentAngle = Math.atan2(world.y - pivotY, world.x - pivotX);
        const deltaAngle = currentAngle - mouseAngle;

        refs.hasDraggedRef.current = true;

        const updates: LiveUpdate[] = [];

        for (const [uid, orig] of refs.rotateStartDataRef.current.entries()) {
          const dx = orig.x - pivotX;
          const dy = orig.y - pivotY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          let newX = orig.x;
          let newY = orig.y;
          const newAngle = orig.angle - deltaAngle * (180 / Math.PI);

          if (dist >= 0.5) {
            const origAngleFromPivot = Math.atan2(dy, dx);
            newX = pivotX + dist * Math.cos(origAngleFromPivot + deltaAngle);
            newY = pivotY + dist * Math.sin(origAngleFromPivot + deltaAngle);
          }

          const mesh = refs.spriteMapRef.current.get(uid);
          if (mesh) {
            mesh.position.set(newX, newY);
            mesh.rotation = -newAngle * (Math.PI / 180);

            const angleRad = -newAngle * (Math.PI / 180);
            const cosA = Math.cos(angleRad);
            const sinA = Math.sin(angleRad);
            const localVerts = mesh.geometry.positions;
            let minX = Infinity,
              minY = Infinity,
              maxX = -Infinity,
              maxY = -Infinity;
            for (let i = 0; i < localVerts.length; i += 2) {
              const lx = localVerts[i];
              const ly = localVerts[i + 1];
              const wx = newX + lx * cosA - ly * sinA;
              const wy = newY + lx * sinA + ly * cosA;
              if (wx < minX) minX = wx;
              if (wy < minY) minY = wy;
              if (wx > maxX) maxX = wx;
              if (wy > maxY) maxY = wy;
            }
            refs.boundsMapRef.current.set(uid, {
              x: minX,
              y: minY,
              width: maxX - minX,
              height: maxY - minY,
            });
          }

          updates.push({
            uid,
            x: Math.round(newX),
            y: Math.round(newY),
            angle: Math.round(newAngle),
          });
        }

        refs.updateSelectionOutlinesRef.current();
        scheduleLiveUpdates(updates);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      // macOS reports Ctrl+left-click as a context menu; it is a selection
      // modifier here, so keep the browser menu from opening over the canvas.
      if (e.ctrlKey && e.button === 0) e.preventDefault();
      if (isPlacingNow()) {
        e.preventDefault();
        useSceneStore.getState().clearPlacing();
      }
    };

    const onMouseLeave = () => {
      refs.placePreviewMouseRef.current.isOver = false;
      refs.updatePlacePreviewRef.current(undefined, undefined, false);
    };

    const onMouseEnter = () => {
      refs.placePreviewMouseRef.current.isOver = true;
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 1) {
        refs.isPanningRef.current = false;
        return;
      }

      if (e.button === 0) {
        if (refs.isPanningRef.current) {
          refs.isPanningRef.current = false;
        }

        // Press on an entity released within the drag threshold: a click
        const pendingPress = refs.pendingEntityPressRef.current;
        if (pendingPress) {
          refs.pendingEntityPressRef.current = null;
          if (pendingPress.rotates) cancelPreparedRotation(refs);
          applyEntityClick(
            refs,
            pendingPress.uid,
            combineSelectionModes(pendingPress.mode, getSelectionMode(e)),
          );
        }

        // End marquee
        if (refs.isMarqueeRef.current) {
          refs.isMarqueeRef.current = false;
          refs.marqueeJustCompletedRef.current = true;
          const rect = canvas.getBoundingClientRect();
          const ex = e.clientX - rect.left;
          const ey = e.clientY - rect.top;
          const { x: sx, y: sy } = refs.marqueeStartRef.current;
          const marX = Math.min(sx, ex);
          const marY = Math.min(sy, ey);
          const marW = Math.abs(ex - sx);
          const marH = Math.abs(ey - sy);
          // Ctrl/Cmd/Shift adds, Alt subtracts (held at press or release)
          const mode = combineSelectionModes(
            refs.marqueeModeRef.current,
            getSelectionMode(e),
          );
          refs.marqueeModeRef.current = "replace";
          const originUid = refs.marqueeOriginUidRef.current;
          refs.marqueeOriginUidRef.current = null;

          if (
            marW > MARQUEE_DRAG_THRESHOLD_PX ||
            marH > MARQUEE_DRAG_THRESHOLD_PX
          ) {
            const selected: string[] = [];
            const { camera: currentCamera, marqueeSelectMode } =
              useSceneStore.getState();
            const marquee = { x: marX, y: marY, width: marW, height: marH };
            for (const [uid, sprite] of refs.spriteMapRef.current) {
              if (!sprite.visible) continue;
              const cachedBounds = refs.boundsMapRef.current.get(uid);
              const b = cachedBounds
                ? transformBounds(cachedBounds, currentCamera)
                : sprite.getBounds();
              if (isBoundsInMarquee(b, marquee, marqueeSelectMode)) {
                selected.push(uid);
              }
            }
            const store = useSceneStore.getState();
            store.setSelection(
              resolveMarqueeSelection(store.selectedUIDs, selected, mode),
            );
          } else if (originUid !== null) {
            // Dragged off an entity and back to the press point: a click on it
            applyEntityClick(refs, originUid, mode);
          } else if (mode === "replace") {
            useSceneStore.getState().setSelection([]);
          }

          refs.marqueeGraphicsRef.current?.clear();
        }

        // End move drag
        if (refs.isDraggingEntityRef.current) {
          refs.isDraggingEntityRef.current = false;
          if (refs.hasDraggedRef.current) {
            const pending = refs.latestDragUpdatesRef.current;
            flushLiveUpdates();
            refs.latestDragUpdatesRef.current = null;
            if (pending && pending.length > 0) {
              const patches: WorldTransformPatch[] = pending.map((u) => ({
                uid: u.uid,
                ...(u.x !== undefined && u.y !== undefined
                  ? { position: { x: u.x, y: u.y } }
                  : {}),
              }));
              updateWorldTransform(patches, true);
            }
          }
          refs.dragPreviewPositionsRef.current.clear();
          refs.hasDraggedRef.current = false;
          refs.dragStartVerticesRef.current.clear();
          refs.dragStartBoundsRef.current.clear();
        }

        // End rotate
        if (refs.isRotatingRef.current) {
          refs.isRotatingRef.current = false;
          if (refs.hasDraggedRef.current) {
            const pending = refs.latestDragUpdatesRef.current;
            flushLiveUpdates();
            refs.latestDragUpdatesRef.current = null;
            if (pending && pending.length > 0) {
              const patches: WorldTransformPatch[] = pending.map((u) => ({
                uid: u.uid,
                ...(u.x !== undefined && u.y !== undefined
                  ? { position: { x: u.x, y: u.y } }
                  : {}),
                ...(u.angle !== undefined ? { angle: u.angle } : {}),
              }));
              updateWorldTransform(patches);
            }
          }
          refs.hasDraggedRef.current = false;
          refs.dragStartVerticesRef.current.clear();
          refs.dragStartBoundsRef.current.clear();
        }
      }
    };

    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || !isPlacingNow()) return;
      const {
        placingTemplate,
        placingPrefab,
        placingClipboard,
        camera,
        instantiatePlacingPrefab,
        instantiatePlacingClipboard,
      } = useSceneStore.getState();
      const rect = canvas.getBoundingClientRect();
      const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, camera);

      if (placingClipboard) instantiatePlacingClipboard(world.x, world.y);
      else if (placingPrefab) instantiatePlacingPrefab(world.x, world.y);
      else if (placingTemplate) addEntity(placingTemplate, world.x, world.y);
    };

    // Capture phase on window runs before Pixi's canvas listeners, so these
    // per-press flags start clean even when the previous press never produced
    // a click on the viewport (released outside it, or macOS Ctrl+click).
    const onPointerDownCapture = () => {
      refs.entityClickHandledRef.current = false;
      refs.marqueeJustCompletedRef.current = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (cancelSelectionGesture(refs)) {
        e.preventDefault();
        return;
      }
      // Esc there cancels an edit or closes the dialog; it must not end placing too.
      if (e.target instanceof Element && e.target.closest(ESCAPE_OWNER_SELECTOR)) return;
      if (isPlacingNow()) {
        e.preventDefault();
        useSceneStore.getState().clearPlacing();
      }
    };

    const onBlur = () => {
      cancelSelectionGesture(refs);
    };

    window.addEventListener("pointerdown", onPointerDownCapture, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    canvas.addEventListener("click", onClick);
    canvas.addEventListener("contextmenu", onContextMenu);
    canvas.addEventListener("mouseleave", onMouseLeave);
    canvas.addEventListener("mouseenter", onMouseEnter);

    return () => {
      window.removeEventListener("pointerdown", onPointerDownCapture, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("contextmenu", onContextMenu);
      canvas.removeEventListener("mouseleave", onMouseLeave);
      canvas.removeEventListener("mouseenter", onMouseEnter);
    };
  }, [
    refs,
    appReadyRevision,
    setCamera,
    addEntity,
    updateWorldTransform,
    setParallaxOriginNormalized,
    scheduleLiveUpdates,
    flushLiveUpdates,
  ]);

  const zoomBy = useCallback(
    (factor: number, center?: { x: number; y: number }) => {
      const canvas = (refs.appRef.current?.canvas ||
        refs.containerRef.current?.querySelector("canvas")) as
        | HTMLCanvasElement
        | undefined;
      if (!canvas) return;

      const store = useSceneStore.getState();
      const rect = canvas.getBoundingClientRect();
      const mx = center ? center.x : rect.width / 2;
      const my = center ? center.y : rect.height / 2;
      const viewportSize = { width: rect.width, height: rect.height };
      const minZoom = store.clampZoomToScene
        ? computeSceneMinZoom(
            calculateSceneBounds(
              store.scene.entities,
              refs.boundsMapRef.current,
            ),
            viewportSize,
          )
        : 0.1;
      const newZoom = Math.max(
        minZoom,
        Math.min(10, store.camera.zoom * factor),
      );
      if (newZoom !== store.camera.zoom) {
        setCamera({
          zoom: newZoom,
          x: mx - (mx - store.camera.x) * (newZoom / store.camera.zoom),
          y: my - (my - store.camera.y) * (newZoom / store.camera.zoom),
        });
      }
    },
    [refs, setCamera],
  );

  const zoomIn = useCallback(() => {
    zoomBy(1.2);
  }, [zoomBy]);

  const zoomOut = useCallback(() => {
    zoomBy(1 / 1.2);
  }, [zoomBy]);

  const resetZoom = useCallback(
    (center?: { x: number; y: number }) => {
      const canvas = (refs.appRef.current?.canvas ||
        refs.containerRef.current?.querySelector("canvas")) as
        | HTMLCanvasElement
        | undefined;
      if (!canvas) return;

      const store = useSceneStore.getState();
      const rect = canvas.getBoundingClientRect();
      const mx = center ? center.x : rect.width / 2;
      const my = center ? center.y : rect.height / 2;
      const newZoom = DEFAULT_VIEWPORT_ZOOM;
      if (newZoom !== store.camera.zoom) {
        setCamera({
          zoom: newZoom,
          x: mx - (mx - store.camera.x) * (newZoom / store.camera.zoom),
          y: my - (my - store.camera.y) * (newZoom / store.camera.zoom),
        });
      }
    },
    [refs, setCamera],
  );


  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        targetEl?.isContentEditable
      )
        return;

      // Except for undo and redo, these shortcuts act on the scene, which is hidden behind the character tab.
      if (getShownCharacterPath() !== null) {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const key = e.key.toLowerCase();
        // Ctrl+A and Ctrl+D do nothing, but must not select the page's text or bookmark the page.
        if (["a", "d", "y", "z"].includes(key)) e.preventDefault();
        // An open dialog, such as the one that saves the character, covers the tab.
        if (document.querySelector('[aria-modal="true"]')) return;
        if (key === "y" || (key === "z" && e.shiftKey)) stepShownHistory("redo");
        else if (key === "z") stepShownHistory("undo");
        return;
      }

      const store = useSceneStore.getState();

      // Fit to scene (0)
      const isFitKey =
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        !e.altKey &&
        (e.key === "0" || e.code === "Numpad0");

            if (isFitKey) {
        e.preventDefault();
        store.fitViewToScene();
        return;
      }

      // Reset Zoom to 100% (9)
      const isResetZoomKey =
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        !e.altKey &&
        (e.key === "9" || e.code === "Digit9" || e.code === "Numpad9");

      if (isResetZoomKey) {
        e.preventDefault();
        resetZoom();
        return;
      }

      // Zoom In (+) / Zoom Out (-)
      const isZoomInKey =
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.key === "+" || e.key === "=" || e.code === "NumpadAdd");
      const isZoomOutKey =
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.key === "-" || e.code === "NumpadSubtract" || e.code === "Minus");

      if (isZoomInKey) {
        e.preventDefault();
        zoomIn();
        return;
      }

      if (isZoomOutKey) {
        e.preventDefault();
        zoomOut();
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (hasSelectionGestureInProgress(refs) || store.selectedUIDs.length === 0) {
          return;
        }
        store.deleteSelected();
        return;
      }
      // Shift, not the key's case, decides redo: Caps Lock also reports "Z".
      if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        store.redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        store.duplicateSelected();
        return;
      }
      // Highlighting the page text would make the next Ctrl/Cmd+C copy that text, not the entities.
      // (The Hierarchy handles Ctrl/Cmd+A itself, as select all entities, before this runs.)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "q" || e.key === "Q") store.setTool("grab");
      if (e.key === "s" || e.key === "S") store.setTool("select");
      if (e.key === "w" || e.key === "W") store.setTool("move");
      if (e.key === "e" || e.key === "E") store.setTool("rotate");
      if (e.key === "g" || e.key === "G") store.toggleGrid();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [refs, zoomIn, zoomOut, resetZoom]);

  const onViewportClick = useCallback(() => {
    const { tool } = useSceneStore.getState();

    // Consume marquee-complete flag to prevent deselect
    if (refs.marqueeJustCompletedRef.current) {
      refs.marqueeJustCompletedRef.current = false;
      return;
    }

    if (tool === "select" || tool === "move" || tool === "rotate") {
      if (refs.entityClickHandledRef.current) {
        refs.entityClickHandledRef.current = false;
        return;
      }
      useSceneStore.getState().setSelection([]);
    }
  }, [refs]);

  return {
    onEntityPointerDown,
    onStartGizmoDrag,
    onViewportClick,
    zoomIn,
    zoomOut,
    resetZoom,
  };
}
