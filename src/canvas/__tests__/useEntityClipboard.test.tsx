// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { StrictMode, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseClipboardEntities } from '../../io/clipboardEntities';
import { useSceneStore } from '../../store/sceneStore';
import { useWorkspaceTabs } from '../../store/workspaceTabs';
import type { ProjectCharacterEntry } from '../../types';
import { useEntityClipboard } from '../useEntityClipboard';

const ENTITY_XML = '<Entity id="1" editorEntityUID="a"><EntityName>a.ent</EntityName><Position x="1" y="2" z="0" angle="0" /><Entity><FileName>a.ent</FileName></Entity></Entity>';

// Viewport at (100, 50), 400x200 px; scene origin at its (10, 20), zoom 2.
const VIEWPORT_RECT = { left: 100, top: 50, width: 400, height: 200 } as DOMRect;
const CAMERA = { x: 10, y: 20, zoom: 2 };
const VIEWPORT_CENTER = { x: 95, y: 40, z: 0 };

function Harness({ isSelectionGestureActive, dialog = false }: {
  isSelectionGestureActive?: () => boolean;
  dialog?: boolean;
} = {}) {
  const containerRef = useRef<HTMLDivElement>(null);
  useEntityClipboard(containerRef, isSelectionGestureActive);
  return (
    <div>
      <div ref={containerRef}><canvas /></div>
      <button>Panel</button>
      <p>Some text</p>
      <input />
      <textarea />
      <select />
      <div contentEditable suppressContentEditableWarning tabIndex={0}><span>editable</span></div>
      {dialog && <div role="dialog" aria-modal="true"><p>Dialog text</p><button>Dialog</button></div>}
    </div>
  );
}

function fireClipboard(type: 'copy' | 'cut' | 'paste', target: Element = document.body, text = '') {
  const data = new Map<string, string>(text ? [['text/plain', text]] : []);
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (format: string) => data.get(format) ?? '',
      setData: (format: string, value: string) => data.set(format, value),
    },
  });
  act(() => { target.dispatchEvent(event); });
  return { prevented: event.defaultPrevented, written: data.get('text/plain') };
}

const entityCount = () => useSceneStore.getState().scene.entities.length;
const lastPosition = () => useSceneStore.getState().scene.entities.at(-1)!.position;

describe('useEntityClipboard', () => {
  beforeEach(() => {
    useSceneStore.getState().loadScene(`<Ethanon><EntitiesInScene>${ENTITY_XML}</EntitiesInScene></Ethanon>`);
    useSceneStore.getState().selectEntity('a');
    useSceneStore.setState({ camera: CAMERA, pasteMode: 'immediate', placingClipboard: null });
    render(<StrictMode><Harness /></StrictMode>);
    document.querySelector('canvas')!.parentElement!.getBoundingClientRect = () => VIEWPORT_RECT;
  });

  afterEach(() => {
    useSceneStore.setState({ pasteMode: 'immediate', placingClipboard: null });
    window.getSelection()?.removeAllRanges();
    cleanup();
  });

  it('leaves the hidden scene alone while the character tab is shown', () => {
    const xml = fireClipboard('copy').written!;
    useSceneStore.setState({ projectCharacters: [{ name: 'a.character', relativePath: 'a.character' } as ProjectCharacterEntry] });
    useWorkspaceTabs.getState().openCharacter('a.character');
    expect(fireClipboard('copy').written).toBeUndefined();
    fireClipboard('cut');
    fireClipboard('paste', document.body, xml);
    expect(entityCount()).toBe(1);
    useWorkspaceTabs.getState().closeCharacter();
    fireClipboard('cut');
    expect(entityCount()).toBe(0);
    useSceneStore.setState({ projectCharacters: [] });
  });

  it('copies the selection as XML and pastes it once per event', () => {
    const copied = fireClipboard('copy');
    expect(copied.prevented).toBe(true);
    expect(parseClipboardEntities(copied.written!)).toHaveLength(1);

    expect(fireClipboard('paste', document.querySelector('button')!, copied.written).prevented).toBe(true);
    expect(entityCount()).toBe(2);
    fireClipboard('paste', document.body, copied.written);
    expect(entityCount()).toBe(3);
  });

  it('pastes at the pointer, using the camera at paste time', () => {
    fireEvent.mouseMove(document.querySelector('canvas')!, { clientX: 150, clientY: 90 });
    fireClipboard('paste', document.body, ENTITY_XML);
    expect(lastPosition()).toEqual({ x: 20, y: 10, z: 0 });

    useSceneStore.setState({ camera: { x: 0, y: 0, zoom: 1 } });
    fireClipboard('paste', document.body, ENTITY_XML);
    expect(lastPosition()).toEqual({ x: 50, y: 40, z: 0 });
  });

  it('pastes at the viewport center when the pointer is elsewhere or unknown', () => {
    fireClipboard('paste', document.body, ENTITY_XML);
    expect(lastPosition()).toEqual(VIEWPORT_CENTER);

    const canvas = document.querySelector('canvas')!;
    fireEvent.mouseMove(canvas, { clientX: 150, clientY: 90 });
    // Over a panel, even one drawn on top of the viewport.
    fireEvent.mouseMove(document.querySelector('button')!, { clientX: 150, clientY: 90 });
    fireClipboard('paste', document.body, ENTITY_XML);
    expect(lastPosition()).toEqual(VIEWPORT_CENTER);

    fireEvent.mouseMove(canvas, { clientX: 150, clientY: 90 });
    document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
    fireClipboard('paste', document.body, ENTITY_XML);
    expect(lastPosition()).toEqual(VIEWPORT_CENTER);
  });

  it('cuts the selection: writes its XML and deletes it as one undo step', () => {
    const historyIndex = useSceneStore.getState().historyIndex;
    const cut = fireClipboard('cut');
    expect(cut.prevented).toBe(true);
    expect(parseClipboardEntities(cut.written!)).toHaveLength(1);
    expect(entityCount()).toBe(0);
    expect(useSceneStore.getState().selectedUIDs).toEqual([]);
    expect(useSceneStore.getState().historyIndex).toBe(historyIndex + 1);

    act(() => useSceneStore.getState().undo());
    expect(entityCount()).toBe(1);

    fireClipboard('paste', document.body, cut.written);
    expect(entityCount()).toBe(2);
  });

  it('does not cut or delete when nothing is selected or text is highlighted', () => {
    act(() => useSceneStore.getState().setSelection([]));
    expect(fireClipboard('cut')).toEqual({ prevented: false, written: undefined });
    expect(entityCount()).toBe(1);

    act(() => useSceneStore.getState().selectEntity('a'));
    window.getSelection()!.selectAllChildren(document.querySelector('p')!);
    expect(fireClipboard('cut')).toEqual({ prevented: false, written: undefined });
    expect(entityCount()).toBe(1);
  });

  it('keeps the current clipboard when no entity is selected', () => {
    act(() => useSceneStore.getState().setSelection([]));
    expect(fireClipboard('copy')).toEqual({ prevented: false, written: undefined });
  });

  it('lets the browser copy highlighted text', () => {
    window.getSelection()!.selectAllChildren(document.querySelector('p')!);
    expect(fireClipboard('copy')).toEqual({ prevented: false, written: undefined });
  });

  it('does not claim a paste that holds no entities', () => {
    expect(fireClipboard('paste', document.body, 'hello').prevented).toBe(false);
    expect(entityCount()).toBe(1);
  });

  it.each(['input', 'textarea', '[contenteditable] span'])(
    'ignores events from %s',
    selector => {
      const target = document.querySelector(selector)!;
      expect(fireClipboard('copy', target)).toEqual({ prevented: false, written: undefined });
      expect(fireClipboard('cut', target)).toEqual({ prevented: false, written: undefined });
      expect(fireClipboard('paste', target, ENTITY_XML).prevented).toBe(false);
      expect(entityCount()).toBe(1);
    },
  );

  it('ignores cut and paste anywhere while a dialog is open, then handles them once it closes', () => {
    cleanup();
    const { rerender } = render(<Harness dialog />);
    document.querySelector('canvas')!.parentElement!.getBoundingClientRect = () => VIEWPORT_RECT;

    // Clicking a dialog's plain text leaves focus on the body.
    for (const target of [document.body, document.querySelector('[aria-modal] p')!]) {
      expect(fireClipboard('copy', target)).toEqual({ prevented: false, written: undefined });
      expect(fireClipboard('cut', target)).toEqual({ prevented: false, written: undefined });
      expect(fireClipboard('paste', target, ENTITY_XML).prevented).toBe(false);
    }
    expect(entityCount()).toBe(1);
    expect(useSceneStore.getState().selectedUIDs).toEqual(['a']);

    rerender(<Harness />);
    expect(fireClipboard('paste', document.body, ENTITY_XML).prevented).toBe(true);
    expect(entityCount()).toBe(2);
  });

  it('ignores events sent to the body while a text field has focus', () => {
    document.querySelector('input')!.focus();
    expect(fireClipboard('copy').prevented).toBe(false);
    expect(fireClipboard('paste', document.body, ENTITY_XML).prevented).toBe(false);
    expect(entityCount()).toBe(1);
  });

  it('handles entity copy and paste while a select has focus', () => {
    const select = document.querySelector('select')!;
    select.focus();

    const copied = fireClipboard('copy', select);
    expect(copied.prevented).toBe(true);
    expect(copied.written).toContain('<Entity');

    const pasted = fireClipboard('paste', select, ENTITY_XML);
    expect(pasted.prevented).toBe(true);
    expect(entityCount()).toBe(2);
  });

  it('stops listening after unmount', () => {
    cleanup();
    expect(fireClipboard('paste', document.body, ENTITY_XML).prevented).toBe(false);
    expect(entityCount()).toBe(1);
  });

  describe('Ctrl/Cmd+Shift+V pastes in place', () => {
    const ORIGINAL = { x: 1, y: 2, z: 0 };
    const keyDown = (init: KeyboardEventInit, target: Element = document.body) =>
      act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });

    it.each([
      ['Ctrl+Shift+V', { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true }],
      ['Cmd+Shift+V', { key: 'v', code: 'KeyV', metaKey: true, shiftKey: true }],
      ['a non-Latin layout', { key: 'М', code: 'KeyV', ctrlKey: true, shiftKey: true }],
    ])('%s pastes at the copied coordinates, ignoring the pointer', (_name, init) => {
      fireEvent.mouseMove(document.querySelector('canvas')!, { clientX: 150, clientY: 90 });
      keyDown(init);
      expect(fireClipboard('paste', document.body, ENTITY_XML).prevented).toBe(true);
      expect(entityCount()).toBe(2);
      expect(lastPosition()).toEqual(ORIGINAL);
    });

    it('pastes at once even in Place with cursor mode', () => {
      useSceneStore.setState({ pasteMode: 'place' });
      keyDown({ key: 'V', ctrlKey: true, shiftKey: true });
      fireClipboard('paste', document.body, ENTITY_XML);
      expect(entityCount()).toBe(2);
      expect(lastPosition()).toEqual(ORIGINAL);
      expect(useSceneStore.getState().placingClipboard).toBeNull();
    });

    it('applies only to the paste right after the shortcut', () => {
      keyDown({ key: 'V', ctrlKey: true, shiftKey: true });
      fireClipboard('paste', document.body, ENTITY_XML);
      fireClipboard('paste', document.body, ENTITY_XML);
      expect(lastPosition()).toEqual(VIEWPORT_CENTER);

      keyDown({ key: 'V', ctrlKey: true, shiftKey: true });
      keyDown({ key: 'v', ctrlKey: true });
      fireClipboard('paste', document.body, ENTITY_XML);
      expect(lastPosition()).toEqual(VIEWPORT_CENTER);

      keyDown({ key: 'V', ctrlKey: true, shiftKey: true });
      act(() => { window.dispatchEvent(new Event('blur')); });
      fireClipboard('paste', document.body, ENTITY_XML);
      expect(lastPosition()).toEqual(VIEWPORT_CENTER);
    });

    it('is not consumed by a text field and not reused afterwards', () => {
      const input = document.querySelector('input')!;
      keyDown({ key: 'V', ctrlKey: true, shiftKey: true }, input);
      expect(fireClipboard('paste', input, ENTITY_XML).prevented).toBe(false);
      fireClipboard('paste', document.body, ENTITY_XML);
      expect(lastPosition()).toEqual(VIEWPORT_CENTER);
    });

    it('does not treat Ctrl+Alt+Shift+V as paste in place', () => {
      keyDown({ key: 'V', ctrlKey: true, altKey: true, shiftKey: true });
      fireClipboard('paste', document.body, ENTITY_XML);
      expect(lastPosition()).toEqual(VIEWPORT_CENTER);
    });
  });

  it('queues placingClipboard without adding entities when pasteMode is place', () => {
    useSceneStore.setState({ pasteMode: 'place' });
    const res = fireClipboard('paste', document.body, ENTITY_XML);
    expect(res.prevented).toBe(true);
    expect(entityCount()).toBe(1);
    expect(useSceneStore.getState().placingClipboard).toHaveLength(1);
  });

  it('C1: a gesture in progress blocks cut and paste but not copy', () => {
    cleanup();
    render(<StrictMode><Harness isSelectionGestureActive={() => true} /></StrictMode>);
    document.querySelector('canvas')!.parentElement!.getBoundingClientRect = () => VIEWPORT_RECT;

    expect(fireClipboard('cut')).toEqual({ prevented: false, written: undefined });
    expect(entityCount()).toBe(1);

    expect(fireClipboard('paste', document.body, ENTITY_XML).prevented).toBe(false);
    expect(entityCount()).toBe(1);

    const copied = fireClipboard('copy');
    expect(copied.prevented).toBe(true);
    expect(copied.written).toContain('<Entity');
  });

  it('C2: the gesture check is read at event time', () => {
    let busy = true;
    cleanup();
    render(<StrictMode><Harness isSelectionGestureActive={() => busy} /></StrictMode>);
    document.querySelector('canvas')!.parentElement!.getBoundingClientRect = () => VIEWPORT_RECT;

    expect(fireClipboard('cut')).toEqual({ prevented: false, written: undefined });
    expect(entityCount()).toBe(1);

    busy = false;
    const cut = fireClipboard('cut');
    expect(cut.prevented).toBe(true);
    expect(entityCount()).toBe(0);
  });
});
