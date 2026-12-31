// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toolbar } from '../../components/Toolbar/Toolbar';
import type { ProjectCharacterEntry } from '../../types';
import { hasUnsavedCharacterEdits } from '../../utils/character';
import { useSceneStore } from '../sceneStore';
import { useWorkspaceTabs } from '../workspaceTabs';

const entry = (relativePath: string): ProjectCharacterEntry => {
  const objects = [{ name: 'character', properties: { speed: 5, scale: 1 } }];
  return { name: relativePath, relativePath, handle: {} as ProjectCharacterEntry['handle'], objects, savedObjects: objects };
};
const store = () => useSceneStore.getState();
const objects = (path = 'a.character') => store().projectCharacters.find(c => c.relativePath === path)!.objects!;
const speed = (path?: string) => objects(path)[0].properties.speed;
const setSpeed = (value: number, path = 'a.character') => store().updateCharacterProperties(`npcs/${path}`, { speed: value });
const undo = () => store().undoCharacter('a.character');
const redo = () => store().redoCharacter('a.character');

describe('character undo and redo', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useSceneStore.setState({ projectCharacters: [entry('a.character'), entry('b.character')], characterHistories: {} });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    useWorkspaceTabs.getState().closeCharacter();
    useSceneStore.setState({ projectCharacters: [], characterHistories: {} });
  });

  it('steps through edits of properties and equipment and drops redo steps after a new edit', () => {
    setSpeed(6);
    store().equipCharacterItem('npcs/a.character', 'equippedItem0', 'Axe');
    expect(objects()).toHaveLength(2);
    undo();
    expect(objects()).toHaveLength(1);
    undo();
    expect(speed()).toBe(5);
    expect(hasUnsavedCharacterEdits(store().projectCharacters[0])).toBe(false);
    undo();
    expect(speed()).toBe(5);
    redo();
    redo();
    expect(objects()).toHaveLength(2);
    undo();
    setSpeed(9);
    redo();
    expect(objects()).toHaveLength(1);
    expect(speed()).toBe(9);
  });

  it('joins quick edits of one field, but not other fields, later edits, or edits after an undo', () => {
    for (const value of [6, 7, 8]) { setSpeed(value); vi.advanceTimersByTime(100); }
    store().updateCharacterProperties('npcs/a.character', { scale: 2 });
    undo();
    expect([speed(), objects()[0].properties.scale]).toEqual([8, 1]);
    undo();
    expect(speed()).toBe(5);

    setSpeed(6);
    vi.advanceTimersByTime(600);
    setSpeed(7);
    undo();
    expect(speed()).toBe(6);
    setSpeed(8);
    undo();
    expect(speed()).toBe(6);
  });

  it('makes a drag one step however slow, and each press its own step', () => {
    fireEvent.pointerDown(window);
    setSpeed(6);
    vi.advanceTimersByTime(3000);
    setSpeed(7);
    vi.advanceTimersByTime(3000);
    fireEvent.pointerUp(window);
    setSpeed(8);
    fireEvent.pointerDown(window);
    fireEvent.pointerUp(window);
    setSpeed(9);
    undo();
    expect(speed()).toBe(8);
    undo();
    expect(speed()).toBe(5);
  });

  it('ignores an edit that changes nothing', () => {
    setSpeed(5);
    expect(store().characterHistories).toEqual({});
  });

  it('keeps characters and the scene apart, and the toolbar follows the tab', () => {
    const scene = { undo: vi.fn(), redo: vi.fn() };
    const original = { undo: store().undo, redo: store().redo };
    useSceneStore.setState(scene);
    setSpeed(6);
    setSpeed(7, 'b.character');
    useWorkspaceTabs.getState().openCharacter('a.character');
    render(<Toolbar />);
    fireEvent.click(screen.getByTitle('Undo (Ctrl+Z)'));
    expect([speed(), speed('b.character')]).toEqual([5, 7]);
    fireEvent.click(screen.getByTitle('Redo (Ctrl+Y)'));
    expect(speed()).toBe(6);
    expect(scene.undo).not.toHaveBeenCalled();

    useWorkspaceTabs.getState().showTab('scene');
    fireEvent.click(screen.getByTitle('Undo (Ctrl+Z)'));
    fireEvent.click(screen.getByTitle('Redo (Ctrl+Y)'));
    expect(scene.undo).toHaveBeenCalledTimes(1);
    expect(scene.redo).toHaveBeenCalledTimes(1);
    expect(speed()).toBe(6);
    useSceneStore.setState(original);
  });
});
