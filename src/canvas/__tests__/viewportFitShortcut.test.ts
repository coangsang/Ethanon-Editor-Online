// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { useViewportInteractions } from '../useViewportInteractions';
import { useSceneStore } from '../../store/sceneStore';
import { useWorkspaceTabs } from '../../store/workspaceTabs';
import type { ProjectCharacterEntry } from '../../types';
import { DEFAULT_VIEWPORT_ZOOM } from '../viewportMath';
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

describe('Viewport Fit Scene keyboard shortcut', () => {
  let fitSpy: Mock<() => void>;
  let originalFit: () => void;
  let unmountHook: (() => void) | null = null;

  beforeEach(() => {
    originalFit = useSceneStore.getState().fitViewToScene;
    fitSpy = vi.fn();
    useSceneStore.setState({ fitViewToScene: fitSpy });
  });

  afterEach(() => {
    if (unmountHook) {
      unmountHook();
      unmountHook = null;
    }
    useSceneStore.setState({ fitViewToScene: originalFit });
  });

  function setupHook() {
    const refs = createMockRefs();
    const result = renderHook(() =>
      useViewportInteractions({
        refs,
        setCamera: vi.fn(),
        addEntity: vi.fn(),
        updateWorldTransform: vi.fn(),
        setParallaxOriginNormalized: vi.fn(),
      })
    );
    unmountHook = result.unmount;
    return refs;
  }

  it('runs no scene shortcut while the character tab is shown', () => {
    setupHook();
    const original = useSceneStore.getState();
    const actions = { deleteSelected: vi.fn(), duplicateSelected: vi.fn(), undo: vi.fn(), redo: vi.fn(), setTool: vi.fn() };
    useSceneStore.setState({ ...actions, selectedUIDs: ['a'], projectCharacters: [{ name: 'a.character', relativePath: 'a.character' } as ProjectCharacterEntry] });
    const press = (key: string, ctrlKey = false) => {
      const event = new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const pressAll = () => {
      for (const key of ['Delete', '0', 'w']) press(key);
      return ['z', 'y', 'd'].map(key => press(key, true));
    };
    useWorkspaceTabs.getState().openCharacter('a.character');
    // They must still not reach the browser, such as its bookmark dialog.
    expect(pressAll()).toEqual([true, true, true]);
    for (const action of [...Object.values(actions), fitSpy]) expect(action).not.toHaveBeenCalled();

    useWorkspaceTabs.getState().showTab('scene');
    pressAll();
    for (const action of [...Object.values(actions), fitSpy]) expect(action).toHaveBeenCalledTimes(1);
    useWorkspaceTabs.getState().closeCharacter();
    useSceneStore.setState(original);
  });

  it('undoes and redoes the character in its tab, but not behind a dialog', () => {
    setupHook();
    const original = useSceneStore.getState();
    const undoCharacter = vi.fn();
    const redoCharacter = vi.fn();
    useSceneStore.setState({ undoCharacter, redoCharacter, projectCharacters: [{ name: 'a.character', relativePath: 'a.character' } as ProjectCharacterEntry] });
    useWorkspaceTabs.getState().openCharacter('a.character');
    const pressAll = () => {
      for (const [key, shiftKey] of [['z', false], ['Z', true], ['y', false]] as const) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, ctrlKey: true, cancelable: true }));
      }
    };
    pressAll();
    expect(undoCharacter.mock.calls).toEqual([['a.character']]);
    expect(redoCharacter).toHaveBeenCalledTimes(2);

    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    pressAll();
    dialog.remove();
    expect(undoCharacter).toHaveBeenCalledTimes(1);
    expect(redoCharacter).toHaveBeenCalledTimes(2);
    useWorkspaceTabs.getState().closeCharacter();
    useSceneStore.setState(original);
  });

  it('triggers fitViewToScene when pressing key "0"', () => {
    setupHook();

    const event = new KeyboardEvent('keydown', {
      key: '0',
      code: 'Digit0',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(fitSpy).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('triggers fitViewToScene when pressing Numpad0', () => {
    setupHook();

    const event = new KeyboardEvent('keydown', {
      key: '0',
      code: 'Numpad0',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(fitSpy).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('does NOT trigger fitViewToScene when pressing Shift + 0 (closing parenthesis ")")', () => {
    setupHook();

    const event = new KeyboardEvent('keydown', {
      key: ')',
      code: 'Digit0',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(fitSpy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('does NOT trigger fitViewToScene when pressing Shift + F', () => {
    setupHook();

    const event = new KeyboardEvent('keydown', {
      key: 'F',
      code: 'KeyF',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(fitSpy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('does NOT trigger fitViewToScene when pressing Ctrl + 0 or Meta + 0', () => {
    setupHook();

    const ctrlEvent = new KeyboardEvent('keydown', {
      key: '0',
      code: 'Digit0',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlEvent);
    expect(fitSpy).not.toHaveBeenCalled();
    expect(ctrlEvent.defaultPrevented).toBe(false);

    const metaEvent = new KeyboardEvent('keydown', {
      key: '0',
      code: 'Digit0',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(metaEvent);
    expect(fitSpy).not.toHaveBeenCalled();
    expect(metaEvent.defaultPrevented).toBe(false);
  });

  it('does NOT trigger fitViewToScene when typing in an input element or select element', () => {
    setupHook();

    const input = document.createElement('input');
    document.body.appendChild(input);

    const event = new KeyboardEvent('keydown', {
      key: '0',
      code: 'Digit0',
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(event);

    expect(fitSpy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);

    document.body.removeChild(input);

    const select = document.createElement('select');
    document.body.appendChild(select);
    const selectEvent = new KeyboardEvent('keydown', {
      key: '0',
      code: 'Digit0',
      bubbles: true,
      cancelable: true,
    });
    select.dispatchEvent(selectEvent);

    expect(fitSpy).not.toHaveBeenCalled();
    expect(selectEvent.defaultPrevented).toBe(false);

    document.body.removeChild(select);
  });
  it('triggers resetZoom to DEFAULT_VIEWPORT_ZOOM when pressing key "9"', () => {
    let capturedCam: any = null;
    const refs = createMockRefs();
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 800,
      right: 1000,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    refs.containerRef.current.appendChild(canvas);

    useSceneStore.setState({
      camera: { x: 100, y: 100, zoom: 1.5 },
    });

    const result = renderHook(() =>
      useViewportInteractions({
        refs,
        setCamera: (patch) => {
          capturedCam = patch;
        },
        addEntity: vi.fn(),
        updateWorldTransform: vi.fn(),
        setParallaxOriginNormalized: vi.fn(),
      })
    );
    unmountHook = result.unmount;

    const event = new KeyboardEvent('keydown', {
      key: '9',
      code: 'Digit9',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(capturedCam).not.toBeNull();
    expect(capturedCam.zoom).toBe(DEFAULT_VIEWPORT_ZOOM);
    expect(event.defaultPrevented).toBe(true);
  });

  it('triggers resetZoom when pressing Numpad9', () => {
    let capturedCam: any = null;
    const refs = createMockRefs();
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 800,
      right: 1000,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    refs.containerRef.current.appendChild(canvas);

    useSceneStore.setState({
      camera: { x: 100, y: 100, zoom: 1.5 },
    });

    const result = renderHook(() =>
      useViewportInteractions({
        refs,
        setCamera: (patch) => {
          capturedCam = patch;
        },
        addEntity: vi.fn(),
        updateWorldTransform: vi.fn(),
        setParallaxOriginNormalized: vi.fn(),
      })
    );
    unmountHook = result.unmount;

    const event = new KeyboardEvent('keydown', {
      key: '9',
      code: 'Numpad9',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(capturedCam).not.toBeNull();
    expect(capturedCam.zoom).toBe(DEFAULT_VIEWPORT_ZOOM);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('Viewport undo/redo keyboard shortcuts', () => {
  let undoSpy: Mock<() => void>;
  let redoSpy: Mock<() => void>;
  let original: { undo: () => void; redo: () => void };
  let unmountHook: (() => void) | null = null;

  beforeEach(() => {
    const { undo, redo } = useSceneStore.getState();
    original = { undo, redo };
    undoSpy = vi.fn();
    redoSpy = vi.fn();
    useSceneStore.setState({ undo: undoSpy, redo: redoSpy });
    const result = renderHook(() =>
      useViewportInteractions({
        refs: createMockRefs(),
        setCamera: vi.fn(),
        addEntity: vi.fn(),
        updateWorldTransform: vi.fn(),
        setParallaxOriginNormalized: vi.fn(),
      })
    );
    unmountHook = result.unmount;
  });

  afterEach(() => {
    unmountHook?.();
    unmountHook = null;
    useSceneStore.setState(original);
  });

  function press(init: KeyboardEventInit) {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    window.dispatchEvent(event);
    return event;
  }

  it.each([
    ['Ctrl+Z', { key: 'z', ctrlKey: true }],
    ['Cmd+Z', { key: 'z', metaKey: true }],
    ['Ctrl+Z with Caps Lock', { key: 'Z', ctrlKey: true }],
  ])('%s undoes', (_name, init) => {
    expect(press(init).defaultPrevented).toBe(true);
    expect(undoSpy).toHaveBeenCalledTimes(1);
    expect(redoSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['Ctrl+Y', { key: 'y', ctrlKey: true }],
    ['Ctrl+Shift+Z', { key: 'Z', ctrlKey: true, shiftKey: true }],
    ['Cmd+Shift+Z', { key: 'z', metaKey: true, shiftKey: true }],
  ])('%s redoes', (_name, init) => {
    expect(press(init).defaultPrevented).toBe(true);
    expect(redoSpy).toHaveBeenCalledTimes(1);
    expect(undoSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['Ctrl+A', { key: 'a', ctrlKey: true }],
    ['Cmd+A', { key: 'a', metaKey: true }],
    ['Ctrl+A with Caps Lock', { key: 'A', ctrlKey: true }],
  ])('%s does not highlight the page text', (_name, init) => {
    expect(press(init).defaultPrevented).toBe(true);
  });

  it('leaves Ctrl+A to a text field, and plain A alone', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      const event = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true });
      input.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    } finally {
      input.remove();
    }
    expect(press({ key: 'a' }).defaultPrevented).toBe(false);
  });
});
