// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectDirectoryHandle, ProjectFileHandle } from '../../io/projectFolder';
import { parseCharacter } from '../../io/parseCharacter';
import { Inspector } from '../../panels/Inspector';
import { ViewportTabs } from '../ViewportTabs';
import { useSceneStore } from '../../store/sceneStore';
import { useWorkspaceTabs } from '../../store/workspaceTabs';
import type { ProjectCharacterEntry } from '../../types';

const PATH = 'enemies/spider.character';
const SOURCE = 'character\n{\n\t//speed = 1;\n\tname = Spider;\n\tspeed = 5.0;\n\tscale = 2.0;\n}\n\nEOF____';
let files: Record<string, string>;
let failWrite = false;

const fileHandle = (name: string) => ({
  kind: 'file',
  name,
  getFile: async () => ({ arrayBuffer: async () => new TextEncoder().encode(files[name]).buffer }),
  createWritable: async () => {
    if (failWrite) throw new Error('Disk is full');
    return { write: async (text: string) => { files[name] = text; }, close: async () => {} };
  },
}) as unknown as ProjectFileHandle;

const directory: ProjectDirectoryHandle = {
  kind: 'directory',
  name: 'npcs',
  getDirectoryHandle: async () => directory,
  getFileHandle: async name => fileHandle(name),
  entries: async function* () { for (const name of Object.keys(files)) yield [name, fileHandle(name)]; },
};

const store = () => useSceneStore.getState();
const speed = (path = PATH) => store().projectCharacters.find(c => c.relativePath === path)?.objects?.[0].properties.speed;
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
/** The dialog's own Save; the Inspector header has one too. */
const dialogSave = () => screen.getAllByRole<HTMLButtonElement>('button', { name: 'Save' })[1];
const confirmSave = () => act(async () => { fireEvent.click(dialogSave()); });

describe('saving a character', () => {
  beforeEach(() => {
    files = { 'spider.character': SOURCE };
    failWrite = false;
    const objects = parseCharacter(SOURCE);
    const entry: ProjectCharacterEntry = { name: 'spider.character', relativePath: PATH, handle: fileHandle('spider.character'), objects, savedObjects: objects };
    useSceneStore.setState({ projectCharacters: [entry], characterHistories: {}, rootHandle: directory, projectStatus: 'ready' });
    useWorkspaceTabs.getState().openCharacter(PATH);
    render(<Inspector />);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useWorkspaceTabs.getState().closeCharacter();
    useSceneStore.setState({ projectCharacters: [], rootHandle: null, scenesHandle: null, entitiesHandle: null, projectStatus: 'idle' });
  });

  const editSpeed = () => act(() => store().updateCharacterProperties(`npcs/${PATH}`, { speed: 7 }));

  it('writes the file only after the confirmation', async () => {
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    editSpeed();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    await click('Save');
    expect(screen.getByRole('dialog').textContent).toContain(`every scene that uses npcs/${PATH}`);
    await click('Cancel');
    expect(files['spider.character']).toBe(SOURCE);

    await click('Save');
    await confirmSave();
    expect(files['spider.character']).toBe(SOURCE.replace('\t//speed = 1;\n', '').replace('5.0', '7'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(store().hasUnsavedCharacters()).toBe(false);

    await click('Save');
    expect(dialogSave().disabled).toBe(true);

    // The steps from before the save remain, and an edit right after it is a step of its own.
    act(() => store().updateCharacterProperties(`npcs/${PATH}`, { speed: 8 }));
    act(() => store().undoCharacter(PATH));
    expect([speed(), store().hasUnsavedCharacters()]).toEqual([7, false]);
    act(() => store().undoCharacter(PATH));
    expect([speed(), store().hasUnsavedCharacters()]).toEqual([5, true]);
  });

  it('keeps a value changed outside the editor when it was not edited here', async () => {
    editSpeed();
    files['spider.character'] = SOURCE.replace('2.0', '3.0');
    await click('Save');
    await confirmSave();
    expect(files['spider.character']).toContain('scale = 3.0;');
    expect(store().projectCharacters[0].objects![0].properties).toEqual({ name: 'Spider', speed: 7, scale: 3 });
  });

  it('saves as a new file, opens it, and drops the edits of the original', async () => {
    editSpeed();
    await click('Save');
    await click('Save As New');
    const input = screen.getByLabelText(/New file name/);
    fireEvent.change(input, { target: { value: 'SPIDER' } });
    await click('Create');
    expect(screen.getByRole('alert').textContent).toContain('already exists');
    fireEvent.change(input, { target: { value: 'a/b' } });
    await click('Create');
    expect(screen.getByRole('alert').textContent).toContain('not allowed');
    expect(Object.keys(files)).toEqual(['spider.character']);

    fireEvent.change(input, { target: { value: 'spider-fast' } });
    await click('Create');
    expect(files['spider.character']).toBe(SOURCE);
    expect(files['spider-fast.character']).toContain('speed = 7;');
    expect(useWorkspaceTabs.getState().characterPath).toBe('enemies/spider-fast.character');
    expect([speed(), speed('enemies/spider-fast.character')]).toEqual([5, 7]);
    act(() => store().undoCharacter(PATH));
    expect(speed()).toBe(5);
    expect(store().characterHistories).toEqual({});
    expect(store().hasUnsavedCharacters()).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reports a failed write and keeps the edits', async () => {
    failWrite = true;
    editSpeed();
    await click('Save');
    await confirmSave();
    expect(screen.getByRole('alert').textContent).toBe('Disk is full');
    expect(speed()).toBe(7);
    expect(store().projectStatus).toBe('ready');
    expect(store().hasUnsavedCharacters()).toBe(true);
  });

  describe('when its tab closes', () => {
    const tabs = () => useWorkspaceTabs.getState();
    const dialog = () => screen.queryByRole('dialog')?.getAttribute('aria-label') ?? null;
    beforeEach(() => {
      cleanup();
      render(<ViewportTabs characterPath={PATH} />);
    });

    it('closes at once without edits, and asks with them', async () => {
      editSpeed();
      await click('Close spider');
      expect(dialog()).toBe('Close character');
      await click('Cancel');
      expect([dialog(), tabs().characterPath, speed()]).toEqual([null, PATH, 7]);

      await click('Close spider');
      await click('Save');
      expect(dialog()).toBe('Save character');
      act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
      expect([dialog(), tabs().characterPath, speed()]).toEqual([null, PATH, 7]);

      act(() => store().undoCharacter(PATH));
      await click('Close spider');
      expect([dialog(), tabs().characterPath]).toEqual([null, null]);
    });

    it('saves and closes, but stays open when the write fails', async () => {
      editSpeed();
      failWrite = true;
      await click('Close spider');
      await click('Save');
      await click('Save');
      expect(screen.getByRole('alert').textContent).toBe('Disk is full');
      expect(tabs().characterPath).toBe(PATH);

      failWrite = false;
      await click('Save');
      expect(files['spider.character']).toContain('speed = 7;');
      expect([dialog(), tabs().characterPath, tabs().activeTab]).toEqual([null, null, 'scene']);
    });

    it('discards the edits and their undo steps on request', async () => {
      editSpeed();
      await click('Close spider');
      await click("Don't Save");
      expect(files['spider.character']).toBe(SOURCE);
      expect([tabs().characterPath, speed(), store().hasUnsavedCharacters()]).toEqual([null, 5, false]);
      expect(store().characterHistories).toEqual({});
    });

    it('saves as a new file and closes without opening it', async () => {
      editSpeed();
      await click('Close spider');
      await click('Save');
      await click('Save As New');
      fireEvent.change(screen.getByLabelText(/New file name/), { target: { value: 'spider-fast' } });
      await click('Create');
      expect(files['spider.character']).toBe(SOURCE);
      expect(files['spider-fast.character']).toContain('speed = 7;');
      expect([dialog(), tabs().characterPath, speed(), store().hasUnsavedCharacters()]).toEqual([null, null, 5, false]);
    });

    it('asks before another character replaces it, then opens that one', async () => {
      editSpeed();
      act(() => tabs().openCharacter(PATH));
      expect(dialog()).toBeNull();
      act(() => tabs().openCharacter('hero.character'));
      expect([dialog(), tabs().characterPath]).toEqual(['Close character', PATH]);
      await click("Don't Save");
      expect([dialog(), tabs().characterPath, tabs().activeTab]).toEqual([null, 'hero.character', 'character']);
    });
  });

  it('asks before a refresh discards edits', async () => {
    useSceneStore.setState({ scenesHandle: directory, entitiesHandle: directory });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    editSpeed();
    await store().refreshProject();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(speed()).toBe(7);
  });
});
