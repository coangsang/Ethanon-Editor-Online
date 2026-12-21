// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { useViewportInteractions } from '../useViewportInteractions';
import { useSceneStore } from '../../store/sceneStore';
import { parseClipboardEntities } from '../../io/clipboardEntities';
import type { ViewportRefs } from '../viewportTypes';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

function createMockRefs(): ViewportRefs {
  return {
    containerRef: { current: document.createElement('div') },
    appRef: { current: null },
    worldRef: { current: null },
    gridRef: { current: null },
    entitiesContainerRef: { current: null },
    collisionGraphicsRef: { current: null },
    selectedCollisionGraphicsRef: { current: null },
    selectionRef: { current: null },
    marqueeGraphicsRef: { current: null },
    moveGizmoContainerRef: { current: null },
    spriteMapRef: { current: new Map() },
    particleRuntimesRef: { current: new Map() },
    particleRuntimeSignaturesRef: { current: new Map() },
    activeParticleRuntimeKeysRef: { current: new Set() },
    particleHostStatesRef: { current: new Map() },
    particleCullingEntriesRef: { current: new Map() },
    baseTextureMapRef: { current: new Map() },
    frameTextureMapRef: { current: new Map() },
    textureUrlMapRef: { current: new Map() },
    placeholderTextureRef: { current: null },
    boundsMapRef: { current: new Map() },
    drawSortSignatureRef: { current: '' },
    meshSyncRefsRef: {
      current: {
        entities: null,
        parallaxIntensity: null,
        zAxisDirection: null,
        templates: null,
        templateAtlases: null,
        textureRevision: -1,
        parallaxOrigin: null,
        parallaxActive: false,
      },
    },
    parallaxGeometryActiveRef: { current: false },
    parallaxEntityUIDsRef: { current: new Set() },
    liveFrameRef: { current: null },
    pendingLiveUpdatesRef: { current: null },
    latestDragUpdatesRef: { current: null },
    handledFocusNonceRef: { current: null },
    handledFitNonceRef: { current: null },
    isDraggingEntityRef: { current: false },
    dragStartMouseRef: { current: { x: 0, y: 0 } },
    dragStartPositionsRef: { current: new Map() },
    dragPreviewPositionsRef: { current: new Map() },
    dragStartVerticesRef: { current: new Map() },
    dragStartBoundsRef: { current: new Map() },
    dragStartCentroidRef: { current: { x: 0, y: 0 } },
    hasDraggedRef: { current: false },
    entityClickHandledRef: { current: false },
    lastSceneEntityClickRef: { current: null },
    isRotatingRef: { current: false },
    rotateStartRef: { current: { mouseAngle: 0, pivotX: 0, pivotY: 0 } },
    rotateStartDataRef: { current: new Map() },
    isMarqueeRef: { current: false },
    marqueeStartRef: { current: { x: 0, y: 0 } },
    marqueeJustCompletedRef: { current: false },
    marqueeModeRef: { current: 'replace' },
    marqueeOriginUidRef: { current: null },
    pendingEntityPressRef: { current: null },
    isPanningRef: { current: false },
    lastPanPosRef: { current: { x: 0, y: 0 } },
    updateSelectionOutlinesRef: { current: () => {} },
    placePreviewMeshRef: { current: null },
    placePreviewGraphicsRef: { current: null },
    placePreviewMouseRef: { current: { x: 0, y: 0, isOver: false } },
    updatePlacePreviewRef: { current: () => {} },
  };
}

interface Modifiers {
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

function makeSpriteMock() {
  return {
    visible: true,
    position: { set: vi.fn() },
    rotation: 0,
    geometry: {
      positions: new Float32Array([-10, -10, 10, -10, 10, 10, -10, 10]),
    },
  } as any;
}

describe('useViewportInteractions viewport selection', () => {
  let refs: ViewportRefs;
  let canvas: HTMLCanvasElement;
  let updateWorldTransform: Mock;
  let unmountHook: (() => void) | null = null;
  let nextAnimationFrameId = 1;
  let animationFrames = new Map<number, FrameRequestCallback>();

  beforeEach(() => {
    nextAnimationFrameId = 1;
    animationFrames = new Map();
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        const id = nextAnimationFrameId++;
        animationFrames.set(id, callback);
        return id;
      })
    );
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn((id: number) => {
        animationFrames.delete(id);
      })
    );

    refs = createMockRefs();
    canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 800,
      right: 1000,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    refs.containerRef.current!.appendChild(canvas);
    document.body.appendChild(refs.containerRef.current!);

    refs.spriteMapRef.current.set('a', makeSpriteMock());
    refs.boundsMapRef.current.set('a', { x: 0, y: 0, width: 20, height: 20 });
    refs.spriteMapRef.current.set('b', makeSpriteMock());
    refs.boundsMapRef.current.set('b', { x: 50, y: 0, width: 20, height: 20 });
    refs.spriteMapRef.current.set('c', makeSpriteMock());
    refs.boundsMapRef.current.set('c', { x: 200, y: 200, width: 20, height: 20 });

    useSceneStore.setState({
      tool: 'select',
      selectedUIDs: [],
      camera: { x: 0, y: 0, zoom: 1 },
      marqueeSelectMode: 'intersect',
      placingTemplate: null,
      placingPrefab: null,
      placingClipboard: null,
      parallaxPreviewActive: false,
    });

    updateWorldTransform = vi.fn();
  });

  afterEach(() => {
    if (unmountHook) {
      unmountHook();
      unmountHook = null;
    }
    if (refs.containerRef.current && refs.containerRef.current.parentNode) {
      refs.containerRef.current.parentNode.removeChild(refs.containerRef.current);
    }
    vi.unstubAllGlobals();
  });

  function setupHook() {
    const hook = renderHook(() =>
      useViewportInteractions({
        refs,
        setCamera: vi.fn(),
        addEntity: vi.fn(),
        updateWorldTransform: updateWorldTransform as any,
        setParallaxOriginNormalized: vi.fn(),
      })
    );
    unmountHook = hook.unmount;
    return hook.result;
  }

  function pressEntity(
    result: ReturnType<typeof setupHook>,
    uid: string,
    x: number,
    y: number,
    modifiers: Modifiers = {},
    pointerType: string = 'mouse'
  ) {
    result.current.onEntityPointerDown(uid, {
      button: 0,
      pointerType,
      global: { x, y },
      altKey: modifiers.altKey ?? false,
      ctrlKey: modifiers.ctrlKey ?? false,
      metaKey: modifiers.metaKey ?? false,
      shiftKey: modifiers.shiftKey ?? false,
      stopPropagation: vi.fn(),
    } as any);
  }

  function moveMouse(clientX: number, clientY: number, buttons = 1) {
    window.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY, buttons }));
  }

  function releaseMouse(clientX: number, clientY: number, modifiers: Modifiers = {}) {
    window.dispatchEvent(
      new MouseEvent('mouseup', {
        button: 0,
        clientX,
        clientY,
        altKey: modifiers.altKey ?? false,
        ctrlKey: modifiers.ctrlKey ?? false,
        metaKey: modifiers.metaKey ?? false,
        shiftKey: modifiers.shiftKey ?? false,
      })
    );
  }

  function pressBackground(clientX: number, clientY: number, modifiers: Modifiers = {}) {
    canvas.dispatchEvent(
      new MouseEvent('mousedown', {
        button: 0,
        clientX,
        clientY,
        bubbles: true,
        altKey: modifiers.altKey ?? false,
        ctrlKey: modifiers.ctrlKey ?? false,
        metaKey: modifiers.metaKey ?? false,
        shiftKey: modifiers.shiftKey ?? false,
      })
    );
  }

  describe('A. Click on entity (tool select)', () => {
    it('A1: selects entity on plain click from empty selection', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: [] });
      pressEntity(result, 'a', 10, 10);
      releaseMouse(11, 11);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });

    it('A2: collapses multi-selection on plain click', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a', 'b'] });
      pressEntity(result, 'a', 10, 10);
      releaseMouse(10, 10);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });

    it('A3: toggles selection with Ctrl, Shift, and Meta modifiers', () => {
      const result = setupHook();

      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressEntity(result, 'b', 60, 10, { ctrlKey: true });
      releaseMouse(60, 10, { ctrlKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'b']);

      useSceneStore.setState({ selectedUIDs: ['a', 'b'] });
      pressEntity(result, 'a', 10, 10, { shiftKey: true });
      releaseMouse(10, 10, { shiftKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['b']);

      pressEntity(result, 'c', 210, 210, { metaKey: true });
      releaseMouse(210, 210, { metaKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['b', 'c']);
    });

    it('A4: subtracts entity with Alt and ignores unselected entity', () => {
      const result = setupHook();

      useSceneStore.setState({ selectedUIDs: ['a', 'b'] });
      pressEntity(result, 'a', 10, 10, { altKey: true });
      releaseMouse(10, 10, { altKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['b']);

      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressEntity(result, 'c', 210, 210, { altKey: true });
      releaseMouse(210, 210, { altKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });

    it('A5: uses release modifier when press had none', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a', 'b'] });
      pressEntity(result, 'a', 10, 10);
      releaseMouse(10, 10, { altKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['b']);
    });

    it('A6: press modifier wins over release modifier', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressEntity(result, 'c', 210, 210, { ctrlKey: true });
      releaseMouse(210, 210, { altKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'c']);
    });

    it('A7: tool move behaves like select on plain click', () => {
      const result = setupHook();
      useSceneStore.setState({ tool: 'move', selectedUIDs: ['a', 'b'] });
      pressEntity(result, 'a', 10, 10);
      releaseMouse(10, 10);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });
  });

  describe('B. Drag from entity becomes a marquee', () => {
    it('B1 & B2: starts marquee from entity press and preserves selection on onViewportClick', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: [] });
      pressEntity(result, 'a', 10, 10);
      moveMouse(60, 15, 1);

      expect(refs.isMarqueeRef.current).toBe(true);
      expect(refs.marqueeOriginUidRef.current).toBe('a');
      expect(refs.pendingEntityPressRef.current).toBeNull();

      releaseMouse(60, 15);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'b']);

      expect(refs.marqueeJustCompletedRef.current).toBe(true);
      result.current.onViewportClick();
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'b']);
    });

    it('B3: Ctrl drag from c adds hit entities b and c to existing selection', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressEntity(result, 'c', 210, 210, { ctrlKey: true });
      moveMouse(40, 5, 1);
      releaseMouse(40, 5, { ctrlKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'b', 'c']);
    });
  });

  describe('D. Tiny background marquee', () => {
    it('D1: keeps selection with ctrlKey on tiny background marquee', () => {
      setupHook();
      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressBackground(300, 300, { ctrlKey: true });
      releaseMouse(301, 301, { ctrlKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });

    it('D2: keeps selection with altKey on tiny background marquee', () => {
      setupHook();
      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressBackground(300, 300, { altKey: true });
      releaseMouse(301, 301, { altKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });

    it('D3: clears selection without modifier on tiny background marquee', () => {
      setupHook();
      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressBackground(300, 300);
      releaseMouse(301, 301);
      expect(useSceneStore.getState().selectedUIDs).toEqual([]);
    });
  });

  describe('E. Marquee select mode (background marquee)', () => {
    it('selects intersecting entities, contained entities, and skips hidden sprites', () => {
      setupHook();

      useSceneStore.setState({ selectedUIDs: [], marqueeSelectMode: 'intersect' });
      pressBackground(-5, -5);
      moveMouse(60, 25, 1);
      releaseMouse(60, 25);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'b']);

      useSceneStore.setState({ selectedUIDs: [], marqueeSelectMode: 'contain' });
      pressBackground(-5, -5);
      moveMouse(60, 25, 1);
      releaseMouse(60, 25);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);

      refs.spriteMapRef.current.get('b')!.visible = false;
      useSceneStore.setState({ selectedUIDs: [], marqueeSelectMode: 'intersect' });
      pressBackground(-5, -5);
      moveMouse(60, 25, 1);
      releaseMouse(60, 25);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });
  });

  describe('G. Regressions', () => {
    it('G1: drag off and back within 4 px acts as click (plain and Alt)', () => {
      const result = setupHook();

      useSceneStore.setState({ selectedUIDs: [] });
      pressEntity(result, 'a', 10, 10);
      moveMouse(40, 10, 1);
      moveMouse(11, 10, 1);
      releaseMouse(11, 10);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);

      useSceneStore.setState({ selectedUIDs: ['a', 'b'] });
      pressEntity(result, 'a', 10, 10, { altKey: true });
      moveMouse(40, 10, 1);
      moveMouse(11, 10, 1);
      releaseMouse(11, 10, { altKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['b']);
    });

    it('G2: lost mouseup during entity press cancels pending press without marquee', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['c'] });
      pressEntity(result, 'a', 10, 10);
      moveMouse(60, 10, 0);

      expect(refs.pendingEntityPressRef.current).toBeNull();
      expect(refs.isMarqueeRef.current).toBe(false);

      moveMouse(100, 100, 1);
      expect(refs.isMarqueeRef.current).toBe(false);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['c']);
    });

    it('G3: lost mouseup during background marquee cancels marquee without changing selection', () => {
      setupHook();
      useSceneStore.setState({ selectedUIDs: ['c'] });
      pressBackground(-5, -5);
      moveMouse(60, 25, 1);
      moveMouse(70, 30, 0);

      expect(refs.isMarqueeRef.current).toBe(false);
      releaseMouse(70, 30);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['c']);
    });

    it('G4: Escape cancels active marquee and prevents default only when cancelling', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['c'] });
      pressBackground(-5, -5);
      moveMouse(60, 25, 1);

      const escActive = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      window.dispatchEvent(escActive);
      expect(escActive.defaultPrevented).toBe(true);
      expect(refs.isMarqueeRef.current).toBe(false);

      releaseMouse(60, 25);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['c']);

      result.current.onViewportClick();
      expect(useSceneStore.getState().selectedUIDs).toEqual(['c']);

      const escIdle = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      window.dispatchEvent(escIdle);
      expect(escIdle.defaultPrevented).toBe(false);
    });

    it('G5: window blur cancels pending entity press', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: [] });
      pressEntity(result, 'a', 10, 10);
      window.dispatchEvent(new Event('blur'));
      releaseMouse(10, 10);
      expect(useSceneStore.getState().selectedUIDs).toEqual([]);
    });

    it('G6: window capture pointerdown resets stale click/marquee flags', () => {
      const result = setupHook();
      pressEntity(result, 'a', 10, 10);
      releaseMouse(11, 11);
      expect(refs.entityClickHandledRef.current).toBe(true);

      refs.marqueeJustCompletedRef.current = true;
      canvas.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      expect(refs.entityClickHandledRef.current).toBe(false);
      expect(refs.marqueeJustCompletedRef.current).toBe(false);
    });

    it('G7: contextmenu prevents default with ctrlKey on button 0 and not without ctrlKey', () => {
      setupHook();
      const withCtrl = new MouseEvent('contextmenu', {
        button: 0,
        ctrlKey: true,
        cancelable: true,
        bubbles: true,
      });
      canvas.dispatchEvent(withCtrl);
      expect(withCtrl.defaultPrevented).toBe(true);

      const withoutCtrl = new MouseEvent('contextmenu', {
        button: 0,
        ctrlKey: false,
        cancelable: true,
        bubbles: true,
      });
      canvas.dispatchEvent(withoutCtrl);
      expect(withoutCtrl.defaultPrevented).toBe(false);
    });

    it('G8: Delete does nothing while pendingEntityPressRef is set and works after release', () => {
      const result = setupHook();
      useSceneStore.setState({ tool: 'select', selectedUIDs: ['c'] });
      const originalDeleteSelected = useSceneStore.getState().deleteSelected;
      const deleteSelected = vi.fn();
      useSceneStore.setState({ deleteSelected });
      try {
        pressEntity(result, 'a', 10, 10);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
        expect(deleteSelected).not.toHaveBeenCalled();

        releaseMouse(10, 10);
        expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
        expect(deleteSelected).toHaveBeenCalledTimes(1);
      } finally {
        useSceneStore.setState({ deleteSelected: originalDeleteSelected });
      }
    });
  });

  describe('R. Rotate tool', () => {
    beforeEach(() => {
      const entA = { editorEntityUID: 'a', position: { x: 10, y: 10 }, angle: 0, editorParentEntity: undefined } as any;
      const entB = { editorEntityUID: 'b', position: { x: 60, y: 10 }, angle: 0, editorParentEntity: undefined } as any;
      const entC = { editorEntityUID: 'c', position: { x: 210, y: 210 }, angle: 0, editorParentEntity: undefined } as any;
      useSceneStore.setState({
        tool: 'rotate',
        scene: {
          ...useSceneStore.getState().scene,
          entities: [entA, entB, entC],
        },
      });
    });

    it('R1: plain press prepares rotation and release within 4 px cancels rotation and collapses selection', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a', 'b'] });
      pressEntity(result, 'a', 10, 10);

      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'b']);
      expect(refs.isRotatingRef.current).toBe(true);
      expect(refs.pendingEntityPressRef.current?.rotates).toBe(true);

      releaseMouse(11, 11);
      expect(refs.isRotatingRef.current).toBe(false);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
      expect(updateWorldTransform).not.toHaveBeenCalled();
    });

    it('R2: drag > 4 px rotates and calls updateWorldTransform once while keeping selection', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a', 'b'] });
      pressEntity(result, 'a', 10, 10);
      moveMouse(35, 60, 1);
      releaseMouse(35, 60);

      expect(updateWorldTransform).toHaveBeenCalledTimes(1);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'b']);
    });

    it('R3: jiggle within 4 px does not call updateWorldTransform', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressEntity(result, 'a', 10, 10);
      moveMouse(12, 11, 1);
      releaseMouse(12, 11);

      expect(updateWorldTransform).not.toHaveBeenCalled();
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });

    it('R4: plain press on unselected entity selects it immediately', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: [] });
      pressEntity(result, 'c', 210, 210);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['c']);
    });

    it('R5: Ctrl press behaves like select tool without starting rotation', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a'] });
      pressEntity(result, 'c', 210, 210, { ctrlKey: true });
      expect(refs.isRotatingRef.current).toBe(false);
      releaseMouse(210, 210, { ctrlKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a', 'c']);
    });

    it('R6: Alt drag becomes marquee and subtracts hit entities', () => {
      const result = setupHook();
      useSceneStore.setState({ selectedUIDs: ['a', 'b', 'c'] });
      pressEntity(result, 'a', 10, 10, { altKey: true });
      moveMouse(60, 15, 1);
      expect(refs.isMarqueeRef.current).toBe(true);
      releaseMouse(60, 15, { altKey: true });
      expect(useSceneStore.getState().selectedUIDs).toEqual(['c']);
    });
  });

  describe('T. Touch tap', () => {
    it('T1: touch tap selects immediately and ignores compatibility events', () => {
      const result = setupHook();
      useSceneStore.setState({ tool: 'select', selectedUIDs: ['c'] });
      pressEntity(result, 'a', 10, 10, {}, 'touch');
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
      expect(refs.pendingEntityPressRef.current).toBeNull();

      moveMouse(10, 10, 0);
      pressBackground(10, 10);
      releaseMouse(10, 10);
      result.current.onViewportClick();

      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
      expect(refs.isMarqueeRef.current).toBe(false);
    });

    it('T2: touch tap with ctrlKey toggles selection and preserves it through compatibility events', () => {
      const result = setupHook();
      useSceneStore.setState({ tool: 'select', selectedUIDs: ['c'] });
      pressEntity(result, 'a', 10, 10, { ctrlKey: true }, 'touch');

      moveMouse(10, 10, 0);
      pressBackground(10, 10);
      releaseMouse(10, 10);
      result.current.onViewportClick();

      expect(useSceneStore.getState().selectedUIDs).toEqual(['c', 'a']);
    });

    it('T3: touch tap with rotate tool does not start rotation and selects without updateWorldTransform', () => {
      const result = setupHook();
      useSceneStore.setState({ tool: 'rotate', selectedUIDs: [] });
      pressEntity(result, 'a', 10, 10, {}, 'touch');
      expect(refs.isRotatingRef.current).toBe(false);

      moveMouse(10, 10, 0);
      pressBackground(10, 10);
      releaseMouse(10, 10);
      result.current.onViewportClick();

      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
      expect(updateWorldTransform).not.toHaveBeenCalled();
    });
  });

  describe('H. Clipboard placement', () => {
    const ENTITY_XML =
      '<Entity id="1" editorEntityUID="a"><EntityName>a.ent</EntityName><Position x="1" y="2" z="0" angle="0" /><Entity><FileName>a.ent</FileName></Entity></Entity>';

    beforeEach(() => {
      useSceneStore.getState().loadScene('<Ethanon><EntitiesInScene></EntitiesInScene></Ethanon>');
      useSceneStore.setState({
        tool: 'select',
        selectedUIDs: [],
        camera: { x: 0, y: 0, zoom: 1 },
        marqueeSelectMode: 'intersect',
        placingTemplate: null,
        placingPrefab: null,
        placingClipboard: null,
        parallaxPreviewActive: false,
        snapToGrid: false,
      });
      useSceneStore.getState().setPlacingClipboard(parseClipboardEntities(ENTITY_XML)!);
    });

    it('H1: left click places clipboard entities at cursor once and ends placing', () => {
      setupHook();
      canvas.dispatchEvent(new MouseEvent('click', { button: 0, clientX: 300, clientY: 120, bubbles: true }));

      const state = useSceneStore.getState();
      expect(state.scene.entities).toHaveLength(1);
      expect(state.scene.entities[0].position).toEqual({ x: 300, y: 120, z: 0 });
      expect(state.placingClipboard).toBeNull();
    });

    it('H2: right click cancels placingClipboard and prevents default', () => {
      setupHook();
      const ev = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true });
      canvas.dispatchEvent(ev);

      expect(useSceneStore.getState().placingClipboard).toBeNull();
      expect(ev.defaultPrevented).toBe(true);
    });

    it('H3: Escape key cancels placingClipboard and prevents default when no selection gesture is active', () => {
      setupHook();
      const ev = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      window.dispatchEvent(ev);

      expect(useSceneStore.getState().placingClipboard).toBeNull();
      expect(ev.defaultPrevented).toBe(true);
    });
  });

  describe('H. Placing', () => {
    it('H1: background press does not marquee', () => {
      const result = setupHook();
      useSceneStore.setState({ placingTemplate: 'x.ent', selectedUIDs: ['a'] });
      pressBackground(500, 500);
      expect(refs.isMarqueeRef.current).toBe(false);
      moveMouse(600, 600, 1);
      releaseMouse(600, 600);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
      result.current.onViewportClick();
      expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);
    });

    it('H2: entity press does not select', () => {
      const result = setupHook();
      useSceneStore.setState({ placingTemplate: 'x.ent', selectedUIDs: ['b'] });
      pressEntity(result, 'a', 10, 10);
      expect(refs.pendingEntityPressRef.current).toBeNull();
      expect(refs.entityClickHandledRef.current).toBe(true);
      releaseMouse(10, 10);
      expect(useSceneStore.getState().selectedUIDs).toEqual(['b']);
    });

    it('H3: gizmo press does not drag', () => {
      const result = setupHook();
      refs.appRef.current = { view: canvas } as any;

      useSceneStore.setState({ selectedUIDs: ['a'] });
      result.current.onStartGizmoDrag(
        { button: 0, global: { x: 10, y: 10 }, stopPropagation: vi.fn() } as any,
        'free'
      );
      // Control: without placing, the same press starts a drag.
      expect(refs.isDraggingEntityRef.current).toBe(true);
      releaseMouse(10, 10);
      refs.isDraggingEntityRef.current = false;

      useSceneStore.setState({ placingTemplate: 'x.ent' });
      result.current.onStartGizmoDrag(
        { button: 0, global: { x: 10, y: 10 }, stopPropagation: vi.fn() } as any,
        'free'
      );
      expect(refs.isDraggingEntityRef.current).toBe(false);
    });

    it('H4: full clipboard placement keeps the placed selection', () => {
      const result = setupHook();
      const entities = parseClipboardEntities(
        '<Entity id="1" editorEntityUID="src"><EntityName>s.ent</EntityName><Position x="0" y="0" z="0" angle="0" /><Entity><FileName>s.ent</FileName></Entity></Entity>'
      )!;
      useSceneStore.setState({ placingClipboard: entities, snapToGrid: false, selectedUIDs: ['a'] });
      const before = useSceneStore.getState().scene.entities.length;

      pressBackground(100, 50);
      releaseMouse(100, 50);
      canvas.dispatchEvent(new MouseEvent('click', { button: 0, clientX: 100, clientY: 50, bubbles: true }));
      result.current.onViewportClick();

      const state = useSceneStore.getState();
      expect(state.placingClipboard).toBeNull();
      expect(state.scene.entities).toHaveLength(before + 1);
      expect(state.selectedUIDs).toHaveLength(1);
      const placed = state.scene.entities.find(e => e.editorEntityUID === state.selectedUIDs[0])!;
      expect(placed.entityName).toBe('s.ent');
      expect(placed.position.x).toBe(100);
      expect(placed.position.y).toBe(50);
      // The scene has no 'src', so the pasted entity keeps its UID (a cut then paste keeps refs to it).
      expect(placed.editorEntityUID).toBe('src');
    });

    it('H5: Escape inside a text field or dialog keeps the held paste', () => {
      setupHook();
      const entities = parseClipboardEntities(
        '<Entity id="1" editorEntityUID="src"><EntityName>s.ent</EntityName><Position x="0" y="0" z="0" angle="0" /><Entity><FileName>s.ent</FileName></Entity></Entity>'
      )!;
      useSceneStore.setState({ placingClipboard: entities });

      const input = document.createElement('input');
      document.body.appendChild(input);
      const modal = document.createElement('div');
      modal.setAttribute('aria-modal', 'true');
      const button = document.createElement('button');
      modal.appendChild(button);
      document.body.appendChild(modal);

      try {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(useSceneStore.getState().placingClipboard).not.toBeNull();

        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(useSceneStore.getState().placingClipboard).not.toBeNull();

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(useSceneStore.getState().placingClipboard).toBeNull();
      } finally {
        input.remove();
        modal.remove();
      }
    });

    it('H6: Escape ends template and prefab placing', () => {
      setupHook();
      useSceneStore.setState({ placingTemplate: 'x.ent' });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(useSceneStore.getState().placingTemplate).toBeNull();

      useSceneStore.setState({ placingPrefab: { name: 'p', entities: [] } });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(useSceneStore.getState().placingPrefab).toBeNull();
    });

    it('H7: Escape inside an input keeps template placing', () => {
      setupHook();
      const input = document.createElement('input');
      document.body.appendChild(input);
      try {
        useSceneStore.setState({ placingTemplate: 'x.ent' });
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(useSceneStore.getState().placingTemplate).toBe('x.ent');
      } finally {
        input.remove();
      }
    });

    it('H8: right-click ends any placing', () => {
      setupHook();
      useSceneStore.setState({ placingTemplate: 'x.ent', placingPrefab: null, placingClipboard: null });
      const ev = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true });
      canvas.dispatchEvent(ev);

      const state = useSceneStore.getState();
      expect(state.placingTemplate).toBeNull();
      expect(state.placingPrefab).toBeNull();
      expect(state.placingClipboard).toBeNull();
      expect(ev.defaultPrevented).toBe(true);
    });

    it('H9: template click places at the click point', () => {
      const addEntity = vi.fn();
      const hook = renderHook(() =>
        useViewportInteractions({
          refs,
          setCamera: vi.fn(),
          addEntity,
          updateWorldTransform: vi.fn() as any,
          setParallaxOriginNormalized: vi.fn(),
        })
      );
      unmountHook = hook.unmount;

      useSceneStore.setState({ placingTemplate: 'x.ent' });
      canvas.dispatchEvent(new MouseEvent('click', { button: 0, clientX: 100, clientY: 50, bubbles: true }));

      expect(addEntity).toHaveBeenCalledTimes(1);
      expect(addEntity).toHaveBeenCalledWith('x.ent', 100, 50);
    });

    it('H10: a click while not placing does nothing', () => {
      const addEntity = vi.fn();
      const hook = renderHook(() =>
        useViewportInteractions({
          refs,
          setCamera: vi.fn(),
          addEntity,
          updateWorldTransform: vi.fn() as any,
          setParallaxOriginNormalized: vi.fn(),
        })
      );
      unmountHook = hook.unmount;

      const before = useSceneStore.getState().scene.entities.length;
      canvas.dispatchEvent(new MouseEvent('click', { button: 0, clientX: 100, clientY: 50, bubbles: true }));

      expect(addEntity).not.toHaveBeenCalled();
      expect(useSceneStore.getState().scene.entities).toHaveLength(before);
    });
  });
});
