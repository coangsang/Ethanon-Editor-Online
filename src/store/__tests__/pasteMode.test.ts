// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

const STORAGE_KEY = 'ethanon_paste_mode';
const ENTITY_XML =
  '<Entity id="1" editorEntityUID="a"><EntityName>a.ent</EntityName><Position x="1" y="2" z="0" angle="0" /><Entity><FileName>a.ent</FileName></Entity></Entity>';

describe('pasteMode persistence', () => {
  afterEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  it('defaults to immediate when localStorage key is unset', async () => {
    localStorage.removeItem(STORAGE_KEY);
    vi.resetModules();
    const { useSceneStore } = await import('../sceneStore');
    expect(useSceneStore.getState().pasteMode).toBe('immediate');
  });

  it('reads place from localStorage at module load', async () => {
    localStorage.setItem(STORAGE_KEY, 'place');
    vi.resetModules();
    const { useSceneStore } = await import('../sceneStore');
    expect(useSceneStore.getState().pasteMode).toBe('place');
  });

  it('falls back to immediate when localStorage has bogus value', async () => {
    localStorage.setItem(STORAGE_KEY, 'bogus');
    vi.resetModules();
    const { useSceneStore } = await import('../sceneStore');
    expect(useSceneStore.getState().pasteMode).toBe('immediate');
  });

  it('stores place in localStorage when setPasteMode is called', async () => {
    localStorage.removeItem(STORAGE_KEY);
    vi.resetModules();
    const { useSceneStore } = await import('../sceneStore');
    useSceneStore.getState().setPasteMode('place');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('place');
    expect(useSceneStore.getState().pasteMode).toBe('place');
  });
});

describe('pasteMode behavior', () => {
  let useSceneStore: typeof import('../sceneStore')['useSceneStore'];

  beforeEach(async () => {
    localStorage.removeItem(STORAGE_KEY);
    vi.resetModules();
    ({ useSceneStore } = await import('../sceneStore'));
    useSceneStore.getState().loadScene(`<Ethanon><EntitiesInScene>${ENTITY_XML}</EntitiesInScene></Ethanon>`);
    useSceneStore.setState({ snapToGrid: false, pasteMode: 'place' });
  });

  afterEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  it('queues placingClipboard without adding entities or pushing history in place mode', () => {
    const initialHistoryIndex = useSceneStore.getState().historyIndex;
    const ok = useSceneStore.getState().pasteEntitiesFromXml(ENTITY_XML, { x: 95, y: 40 });
    const state = useSceneStore.getState();

    expect(ok).toBe(true);
    expect(state.scene.entities).toHaveLength(1);
    expect(state.historyIndex).toBe(initialHistoryIndex);
    expect(state.placingClipboard).toHaveLength(1);
    expect(state.placingPrefab).toBeNull();
    expect(state.placingTemplate).toBeNull();
  });

  it('returns false and keeps placingClipboard null on invalid XML', () => {
    const ok = useSceneStore.getState().pasteEntitiesFromXml('not xml', { x: 0, y: 0 });
    expect(ok).toBe(false);
    expect(useSceneStore.getState().placingClipboard).toBeNull();
  });

  it('places the paste once at the cursor and then ends placing', () => {
    useSceneStore.getState().pasteEntitiesFromXml(ENTITY_XML, { x: 0, y: 0 });

    useSceneStore.getState().instantiatePlacingClipboard(95, 40);
    let state = useSceneStore.getState();
    expect(state.scene.entities).toHaveLength(2);
    const lastEntity = state.scene.entities.at(-1)!;
    expect(lastEntity.position).toEqual({ x: 95, y: 40, z: 0 });
    expect(state.selectedUIDs).toEqual([lastEntity.editorEntityUID]);
    expect(state.placingClipboard).toBeNull();

    useSceneStore.getState().instantiatePlacingClipboard(10, 10);
    state = useSceneStore.getState();
    expect(state.scene.entities).toHaveLength(2);
  });

  it('snaps instantiated clipboard entities when snapToGrid is enabled', () => {
    useSceneStore.getState().pasteEntitiesFromXml(ENTITY_XML, { x: 0, y: 0 });
    useSceneStore.setState({ snapToGrid: true, gridSize: 16 });

    useSceneStore.getState().instantiatePlacingClipboard(95, 40);
    const lastEntity = useSceneStore.getState().scene.entities.at(-1)!;
    expect(lastEntity.position).toEqual({ x: 96, y: 48, z: 0 });
  });

  it('clears placingClipboard when setPlacingPrefab or setTool is called', () => {
    useSceneStore.getState().pasteEntitiesFromXml(ENTITY_XML, { x: 0, y: 0 });
    expect(useSceneStore.getState().placingClipboard).not.toBeNull();

    useSceneStore.getState().setPlacingPrefab({ name: 'p', entities: [] });
    expect(useSceneStore.getState().placingClipboard).toBeNull();

    useSceneStore.getState().pasteEntitiesFromXml(ENTITY_XML, { x: 0, y: 0 });
    expect(useSceneStore.getState().placingClipboard).not.toBeNull();

    useSceneStore.getState().setTool('move');
    expect(useSceneStore.getState().placingClipboard).toBeNull();
  });

  it('adds entity immediately and keeps placingClipboard null in immediate mode', () => {
    useSceneStore.setState({ pasteMode: 'immediate' });
    const ok = useSceneStore.getState().pasteEntitiesFromXml(ENTITY_XML, { x: 95, y: 40 });
    const state = useSceneStore.getState();

    expect(ok).toBe(true);
    expect(state.scene.entities).toHaveLength(2);
    expect(state.scene.entities.at(-1)!.position).toEqual({ x: 95, y: 40, z: 0 });
    expect(state.placingClipboard).toBeNull();
  });

  it('ends held paste preview when pasteEntitiesInPlace is called', () => {
    useSceneStore.getState().selectEntity('a');
    const xml = useSceneStore.getState().copySelectedAsXml()!;
    expect(useSceneStore.getState().pasteEntitiesFromXml(xml, { x: 0, y: 0 })).toBe(true);
    expect(useSceneStore.getState().placingClipboard).not.toBeNull();

    expect(useSceneStore.getState().pasteEntitiesInPlace(xml)).toBe(true);
    const state = useSceneStore.getState();
    expect(state.placingClipboard).toBeNull();
    expect(state.scene.entities).toHaveLength(2);
    const pasted = state.scene.entities.find(e => e.editorEntityUID === state.selectedUIDs[0])!;
    expect(pasted.position).toEqual({ x: 1, y: 2, z: 0 });
  });
});

describe('placing cleanup', () => {
  let useSceneStore: typeof import('../sceneStore')['useSceneStore'];
  let isPlacing: typeof import('../sceneStore')['isPlacing'];

  beforeEach(async () => {
    localStorage.removeItem(STORAGE_KEY);
    vi.resetModules();
    ({ useSceneStore, isPlacing } = await import('../sceneStore'));
    useSceneStore.getState().loadScene(`<Ethanon><EntitiesInScene>${ENTITY_XML}</EntitiesInScene></Ethanon>`);
    useSceneStore.setState({ snapToGrid: false, pasteMode: 'immediate' });
  });

  afterEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  it('A1: immediate paste ends template placing', () => {
    useSceneStore.setState({ placingTemplate: 'x.ent' });
    useSceneStore.getState().selectEntity('a');
    const ok = useSceneStore.getState().pasteEntitiesFromXml(useSceneStore.getState().copySelectedAsXml()!, { x: 10, y: 10 });
    const state = useSceneStore.getState();

    expect(ok).toBe(true);
    expect(state.placingTemplate).toBeNull();
    expect(state.placingPrefab).toBeNull();
    expect(state.placingClipboard).toBeNull();
    expect(state.scene.entities).toHaveLength(2);
  });

  it('A2: immediate paste ends prefab placing', () => {
    useSceneStore.setState({ placingPrefab: { name: 'p', entities: [] } });
    useSceneStore.getState().selectEntity('a');
    const ok = useSceneStore.getState().pasteEntitiesFromXml(useSceneStore.getState().copySelectedAsXml()!, { x: 10, y: 10 });
    const state = useSceneStore.getState();

    expect(ok).toBe(true);
    expect(state.placingPrefab).toBeNull();
    expect(state.scene.entities).toHaveLength(2);
  });

  it('A3: pasteEntitiesInPlace ends template placing', () => {
    useSceneStore.setState({ placingTemplate: 'x.ent' });
    useSceneStore.getState().selectEntity('a');
    const ok = useSceneStore.getState().pasteEntitiesInPlace(useSceneStore.getState().copySelectedAsXml()!);

    expect(ok).toBe(true);
    expect(useSceneStore.getState().placingTemplate).toBeNull();
  });

  it('A4: clearPlacing sets all three placing fields to null', () => {
    useSceneStore.setState({
      placingTemplate: 'x.ent',
      placingPrefab: { name: 'p', entities: [] },
      placingClipboard: [],
    });
    useSceneStore.getState().clearPlacing();
    const state = useSceneStore.getState();

    expect(state.placingTemplate).toBeNull();
    expect(state.placingPrefab).toBeNull();
    expect(state.placingClipboard).toBeNull();
  });

  it('A5: isPlacing reflects whether any placing mode is active', () => {
    expect(isPlacing({ placingTemplate: null, placingPrefab: null, placingClipboard: null })).toBe(false);
    expect(isPlacing({ placingTemplate: 'x.ent', placingPrefab: null, placingClipboard: null })).toBe(true);
    expect(isPlacing({ placingTemplate: null, placingPrefab: { name: 'p', entities: [] }, placingClipboard: null })).toBe(true);
    expect(isPlacing({ placingTemplate: null, placingPrefab: null, placingClipboard: [] })).toBe(true);
  });

  it('A6: place mode leaves the scene and history alone', () => {
    useSceneStore.getState().selectEntity('a');
    const xml = useSceneStore.getState().copySelectedAsXml()!;
    useSceneStore.setState({ pasteMode: 'place' });
    const historyLength = useSceneStore.getState().history.length;
    const entityCount = useSceneStore.getState().scene.entities.length;

    const ok = useSceneStore.getState().pasteEntitiesFromXml(xml, { x: 0, y: 0 });
    const state = useSceneStore.getState();

    expect(ok).toBe(true);
    expect(state.placingClipboard).not.toBeNull();
    expect(state.history).toHaveLength(historyLength);
    expect(state.scene.entities).toHaveLength(entityCount);
  });

  it('A7: place mode rejects XML with no root', () => {
    const cycleXml =
      '<Entity id="1" editorEntityUID="x" editorParentEntity="y"><EntityName>x.ent</EntityName><Position x="0" y="0" z="0" angle="0" /><Entity><FileName>x.ent</FileName></Entity></Entity>' +
      '<Entity id="2" editorEntityUID="y" editorParentEntity="x"><EntityName>y.ent</EntityName><Position x="0" y="0" z="0" angle="0" /><Entity><FileName>y.ent</FileName></Entity></Entity>';
    useSceneStore.setState({ pasteMode: 'place' });

    const ok = useSceneStore.getState().pasteEntitiesFromXml(cycleXml, { x: 0, y: 0 });
    expect(ok).toBe(false);
    expect(useSceneStore.getState().placingClipboard).toBeNull();
  });
});
