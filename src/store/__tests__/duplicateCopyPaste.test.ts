import { beforeEach, describe, expect, it } from 'vitest';
import { parseClipboardEntities } from '../../io/clipboardEntities';
import { useSceneStore } from '../sceneStore';

const SCENE_WITH_HIERARCHY_XML = `
<Ethanon>
  <SceneProperties lightIntensity="2" parallaxIntensity="3">
    <Ambient r="0.5" g="0.5" b="0.5" />
    <ZAxisDirection x="0" y="-1" />
  </SceneProperties>
  <EntitiesInScene>
    <Entity id="1" spriteFrame="0" editorEntityUID="parent-uid" editorEntityName="Parent Entity">
      <EntityName>parent.ent</EntityName>
      <Position x="100" y="200" z="0" angle="0" />
      <Entity><FileName>parent.ent</FileName></Entity>
    </Entity>
    <Entity id="2" spriteFrame="0" editorEntityUID="child-uid" editorEntityName="Child Entity" editorParentEntity="parent-uid">
      <EntityName>child.ent</EntityName>
      <Position x="150" y="250" z="0" angle="0" />
      <LocalPosition x="50" y="50" z="0" angle="0" />
      <Entity><FileName>child.ent</FileName></Entity>
    </Entity>
  </EntitiesInScene>
</Ethanon>
`;

describe('Entity Duplicate, Copy, and Paste', () => {
  beforeEach(() => {
    useSceneStore.getState().loadScene(SCENE_WITH_HIERARCHY_XML);
  });

  it('duplicates a single entity with a new UID, new numeric ID, and position offset', () => {
    const store = useSceneStore.getState();
    store.selectEntity('child-uid');
    store.duplicateSelected();

    const entities = useSceneStore.getState().scene.entities;
    expect(entities.length).toBe(3);

    const duplicated = entities.find(e => e.id === 3);
    expect(duplicated).toBeDefined();
    expect(duplicated?.editorEntityUID).not.toBe('child-uid');
    expect(duplicated?.editorEntityUID).toBeTruthy();
    expect(duplicated?.editorEntityName).toBe('Child Entity');
    expect(duplicated?.position.x).toBe(150 + 16);
    expect(duplicated?.position.y).toBe(250 + 16);
    // Since original parent-uid exists in scene, duplicated child retains parent-uid
    expect(duplicated?.editorParentEntity).toBe('parent-uid');
    expect(useSceneStore.getState().selectedUIDs).toEqual([duplicated?.editorEntityUID]);
  });

  it('duplicates a parent entity together with all its children, remapping parent UID', () => {
    const store = useSceneStore.getState();
    store.selectEntity('parent-uid');
    store.duplicateSelected();

    const entities = useSceneStore.getState().scene.entities;
    // Original 2 entities + 2 duplicated entities = 4 entities
    expect(entities.length).toBe(4);

    const duplicatedParent = entities.find(e => e.id === 3);
    const duplicatedChild = entities.find(e => e.id === 4);

    expect(duplicatedParent).toBeDefined();
    expect(duplicatedChild).toBeDefined();

    expect(duplicatedParent?.editorEntityUID).not.toBe('parent-uid');
    expect(duplicatedChild?.editorEntityUID).not.toBe('child-uid');

    // Duplicated child MUST point to duplicated parent's new editorEntityUID, NOT the old parent-uid
    expect(duplicatedChild?.editorParentEntity).toBe(duplicatedParent?.editorEntityUID);
    expect(duplicatedParent?.position.x).toBe(100 + 16);
    expect(duplicatedParent?.position.y).toBe(200 + 16);
  });

  it('pastes in place at the copied coordinates, without snapping, whatever the paste mode', () => {
    useSceneStore.setState({ snapToGrid: true, gridSize: 16, pasteMode: 'place', placingClipboard: null });
    const store = useSceneStore.getState();
    store.selectEntity('parent-uid');
    const xml = store.copySelectedAsXml()!;
    const historyIndex = useSceneStore.getState().historyIndex;

    expect(store.pasteEntitiesInPlace(xml)).toBe(true);

    const state = useSceneStore.getState();
    expect(state.scene.entities).toHaveLength(4);
    const pastedParent = state.scene.entities.find(e => e.id === 3)!;
    const pastedChild = state.scene.entities.find(e => e.id === 4)!;
    expect(pastedParent.position).toEqual({ x: 100, y: 200, z: 0 });
    expect(pastedChild.position).toEqual({ x: 150, y: 250, z: 0 });
    expect(pastedChild.editorParentEntity).toBe(pastedParent.editorEntityUID);
    expect(state.selectedUIDs).toEqual([pastedParent.editorEntityUID]);
    expect(state.historyIndex).toBe(historyIndex + 1);
    expect(state.placingClipboard).toBeNull();

    expect(store.pasteEntitiesInPlace('not xml')).toBe(false);
    expect(useSceneStore.getState().scene.entities).toHaveLength(4);
    useSceneStore.setState({ snapToGrid: false, pasteMode: 'immediate' });
  });

  it('copies and pastes entities into the scene', () => {
    const store = useSceneStore.getState();
    store.selectEntity('parent-uid');
    const xml = store.copySelectedAsXml();
    expect(xml).not.toBeNull();
    expect(parseClipboardEntities(xml!)).toHaveLength(2);

    expect(store.pasteEntitiesFromXml(xml!, { x: 0, y: 0 })).toBe(true);

    const entities = useSceneStore.getState().scene.entities;
    expect(entities.length).toBe(4);

    const pastedParent = entities.find(e => e.id === 3);
    const pastedChild = entities.find(e => e.id === 4);

    expect(pastedParent).toBeDefined();
    expect(pastedChild).toBeDefined();
    expect(pastedChild?.editorParentEntity).toBe(pastedParent?.editorEntityUID);
  });

  it('supports undoing duplicate and paste operations', () => {
    const store = useSceneStore.getState();
    store.selectEntity('parent-uid');
    store.duplicateSelected();

    expect(useSceneStore.getState().scene.entities.length).toBe(4);

    useSceneStore.getState().undo();
    expect(useSceneStore.getState().scene.entities.length).toBe(2);

    useSceneStore.getState().redo();
    expect(useSceneStore.getState().scene.entities.length).toBe(4);
  });

  it('returns null when nothing is selected', () => {
    expect(useSceneStore.getState().copySelectedAsXml()).toBeNull();
  });

  it('pastes several roots with new ids, UIDs, and remapped internal refs', () => {
    const { scene } = useSceneStore.getState();
    useSceneStore.setState({
      scene: {
        ...scene,
        entities: [
          ...scene.entities.map(e => e.editorEntityUID === 'child-uid' ? {
            ...e,
            customData: [{
              type: 'int', name: 'target', value: '3',
              refEditorUID: 'other-uid', refType: 'baseData' as const, refValue: 'id',
            }],
          } : e),
          {
            ...scene.entities[0],
            id: 3, editorEntityUID: 'other-uid', editorEntityName: 'Other', position: { x: 5, y: 6, z: 7 },
          },
        ],
      },
    });
    const store = useSceneStore.getState();
    store.setSelection(['parent-uid', 'other-uid']);
    // Roots at (100, 200) and (5, 6) are centered on (52.5, 103); this target moves them by (100, 100).
    store.pasteEntitiesFromXml(store.copySelectedAsXml()!, { x: 152.5, y: 203 });

    const { scene: after, selectedUIDs } = useSceneStore.getState();
    expect(after.entities).toHaveLength(6);
    expect(new Set(after.entities.map(e => e.id)).size).toBe(6);
    expect(new Set(after.entities.map(e => e.editorEntityUID)).size).toBe(6);

    const [parent, child, other] = after.entities.slice(3);
    expect(selectedUIDs).toEqual([parent.editorEntityUID, other.editorEntityUID]);
    expect(child.editorParentEntity).toBe(parent.editorEntityUID);
    expect(parent.position).toEqual({ x: 200, y: 300, z: 0 });
    expect(child.position).toEqual({ x: 250, y: 350, z: 0 });
    expect(child.localPosition).toEqual({ x: 50, y: 50, z: 0, angle: 0 });
    expect(other.position).toEqual({ x: 105, y: 106, z: 7 });
    expect(child.customData[0]).toMatchObject({
      refEditorUID: other.editorEntityUID,
      value: String(other.id),
    });
  });

  it('reattaches to an outside parent that exists in the target scene', () => {
    const store = useSceneStore.getState();
    store.selectEntity('child-uid');
    store.pasteEntitiesFromXml(store.copySelectedAsXml()!, { x: 300, y: 400 });

    const pasted = useSceneStore.getState().scene.entities[2];
    expect(pasted.editorParentEntity).toBe('parent-uid');
    expect(pasted.position).toEqual({ x: 300, y: 400, z: 0 });
    expect(pasted.localPosition).toEqual({ x: 200, y: 200, z: 0, angle: 0 });
  });

  it('pastes into another scene as a root when the parent is missing, in one undo step', () => {
    const store = useSceneStore.getState();
    store.selectEntity('child-uid');
    const xml = store.copySelectedAsXml()!;

    store.loadScene('<Ethanon><SceneProperties /><EntitiesInScene /></Ethanon>');
    const before = useSceneStore.getState().scene;
    expect(before.entities).toHaveLength(0);
    expect(store.pasteEntitiesFromXml(xml, { x: -20, y: 30 })).toBe(true);

    const { scene, selectedUIDs, history } = useSceneStore.getState();
    expect(scene.entities).toHaveLength(1);
    expect(scene.entities[0].editorParentEntity).toBeUndefined();
    expect(scene.entities[0].localPosition).toBeUndefined();
    expect(scene.entities[0].position).toEqual({ x: -20, y: 30, z: 0 });
    expect(selectedUIDs).toEqual([scene.entities[0].editorEntityUID]);
    expect(history).toHaveLength(2);

    useSceneStore.getState().undo();
    expect(useSceneStore.getState().scene).toEqual(before);
  });

  it('moves children with their parent when the XML has no LocalPosition', () => {
    const entities = SCENE_WITH_HIERARCHY_XML.replace(/<LocalPosition[^>]*>/, '');
    useSceneStore.getState().loadScene('<Ethanon><EntitiesInScene /></Ethanon>');
    expect(useSceneStore.getState().pasteEntitiesFromXml(entities, { x: 0, y: 0 })).toBe(true);
    expect(useSceneStore.getState().scene.entities.map(e => e.position)).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 50, y: 50, z: 0 },
    ]);
  });

  it('snaps the pasted root to the grid when snapping is enabled', () => {
    const store = useSceneStore.getState();
    store.selectEntity('parent-uid');
    useSceneStore.setState({ snapToGrid: true, gridSize: 32 });
    try {
      store.pasteEntitiesFromXml(store.copySelectedAsXml()!, { x: 70, y: -50 });
    } finally {
      useSceneStore.setState({ snapToGrid: false, gridSize: 16 });
    }
    expect(useSceneStore.getState().scene.entities[2].position).toEqual({ x: 64, y: -64, z: 0 });
  });

  it('ignores XML whose parents form a loop', () => {
    const node = (uid: string, parent: string) =>
      `<Entity editorEntityUID="${uid}" editorParentEntity="${parent}"><EntityName>a.ent</EntityName><Position x="0" y="0" z="0" angle="0" /></Entity>`;
    expect(useSceneStore.getState().pasteEntitiesFromXml(node('a', 'b') + node('b', 'a'), { x: 0, y: 0 })).toBe(false);
    expect(useSceneStore.getState().scene.entities).toHaveLength(2);
  });

  it('leaves the scene, selection, and history untouched for text that is not entity XML', () => {
    useSceneStore.getState().selectEntity('parent-uid');
    const before = useSceneStore.getState();
    expect(before.pasteEntitiesFromXml('hello', { x: 0, y: 0 })).toBe(false);
    expect(useSceneStore.getState()).toBe(before);
  });
});

describe('custom data refs across scenes', () => {
  const SCENE_1_XML = `<Ethanon><SceneProperties /><EntitiesInScene>
  <Entity id="5" spriteFrame="0" editorEntityUID="src" editorEntityName="Src">
    <EntityName>src.ent</EntityName><Position x="0" y="0" z="0" angle="0" />
    <Entity><FileName>src.ent</FileName></Entity>
  </Entity>
  <Entity id="6" spriteFrame="0" editorEntityUID="user" editorEntityName="User">
    <EntityName>user.ent</EntityName><Position x="10" y="0" z="0" angle="0" />
    <Entity><FileName>user.ent</FileName><CustomData>
      <Variable><Type>int</Type><Name>idRef</Name><Value refEditorUID="src" refType="baseData" refValue="id">5</Value></Variable>
    </CustomData></Entity>
  </Entity>
</EntitiesInScene></Ethanon>`;

  const SCENE_2_XML = `<Ethanon><SceneProperties /><EntitiesInScene>
  <Entity id="5" spriteFrame="0" editorEntityUID="other" editorEntityName="Other">
    <EntityName>other.ent</EntityName><Position x="0" y="0" z="0" angle="0" />
    <Entity><FileName>other.ent</FileName></Entity>
  </Entity>
</EntitiesInScene></Ethanon>`;

  function loadAndReset(xml: string) {
    useSceneStore.getState().loadScene(xml);
    useSceneStore.setState({ snapToGrid: false, pasteMode: 'immediate' });
  }

  it('keeps a broken ref on cross-scene paste at pointer', () => {
    loadAndReset(SCENE_1_XML);
    useSceneStore.getState().selectEntity('user');
    const xml = useSceneStore.getState().copySelectedAsXml()!;

    loadAndReset(SCENE_2_XML);
    expect(useSceneStore.getState().pasteEntitiesFromXml(xml, { x: 0, y: 0 })).toBe(true);

    const { scene, selectedUIDs } = useSceneStore.getState();
    const pasted = scene.entities.find(e => e.editorEntityUID === selectedUIDs[0])!;
    // Left as a broken ref, as after deleting the target, so the Inspector flags it.
    expect(pasted.customData).toEqual([{
      type: 'int', name: 'idRef', value: '5', refEditorUID: 'src', refType: 'baseData', refValue: 'id',
    }]);
  });

  it('keeps a broken ref on cross-scene paste in place', () => {
    loadAndReset(SCENE_1_XML);
    useSceneStore.getState().selectEntity('user');
    const xml = useSceneStore.getState().copySelectedAsXml()!;

    loadAndReset(SCENE_2_XML);
    expect(useSceneStore.getState().pasteEntitiesInPlace(xml)).toBe(true);

    const { scene, selectedUIDs } = useSceneStore.getState();
    const pasted = scene.entities.find(e => e.editorEntityUID === selectedUIDs[0])!;
    // Left as a broken ref, as after deleting the target, so the Inspector flags it.
    expect(pasted.customData).toEqual([{
      type: 'int', name: 'idRef', value: '5', refEditorUID: 'src', refType: 'baseData', refValue: 'id',
    }]);
  });

  it('keeps the ref on same-scene paste', () => {
    loadAndReset(SCENE_1_XML);
    useSceneStore.getState().selectEntity('user');
    const xml = useSceneStore.getState().copySelectedAsXml()!;

    expect(useSceneStore.getState().pasteEntitiesFromXml(xml, { x: 50, y: 50 })).toBe(true);

    const { scene, selectedUIDs } = useSceneStore.getState();
    const pasted = scene.entities.find(e => e.editorEntityUID === selectedUIDs[0])!;
    expect(pasted.customData[0]).toMatchObject({
      refEditorUID: 'src',
      refType: 'baseData',
      refValue: 'id',
      value: '5',
    });
  });

  it('keeps the UID of a cut entity on paste, so refs to it still resolve', () => {
    loadAndReset(SCENE_1_XML);
    useSceneStore.getState().selectEntity('src');
    const xml = useSceneStore.getState().copySelectedAsXml()!;
    useSceneStore.getState().deleteSelected();

    expect(useSceneStore.getState().pasteEntitiesFromXml(xml, { x: 300, y: 300 })).toBe(true);

    const entities = useSceneStore.getState().scene.entities;
    const pasted = entities.find(e => e.editorEntityUID === 'src')!;
    expect(pasted).toBeDefined();
    expect(useSceneStore.getState().selectedUIDs).toEqual(['src']);
    // The paste gets a new id; the ref to its id follows.
    const user = entities.find(e => e.editorEntityUID === 'user')!;
    expect(user.customData[0]).toMatchObject({ refEditorUID: 'src', value: String(pasted.id) });
    expect(pasted.id).not.toBe(5);
  });

  it('keeps the UID on a cut then paste in place and in Place with cursor mode', () => {
    loadAndReset(SCENE_1_XML);
    useSceneStore.getState().selectEntity('src');
    const xml = useSceneStore.getState().copySelectedAsXml()!;
    useSceneStore.getState().deleteSelected();
    expect(useSceneStore.getState().pasteEntitiesInPlace(xml)).toBe(true);
    expect(useSceneStore.getState().selectedUIDs).toEqual(['src']);

    useSceneStore.getState().deleteSelected();
    useSceneStore.setState({ pasteMode: 'place' });
    expect(useSceneStore.getState().pasteEntitiesFromXml(xml, { x: 0, y: 0 })).toBe(true);
    useSceneStore.getState().instantiatePlacingClipboard(40, 40);
    expect(useSceneStore.getState().selectedUIDs).toEqual(['src']);
  });

  it('gives a new UID when the copied entity is still in the scene', () => {
    loadAndReset(SCENE_1_XML);
    useSceneStore.getState().selectEntity('src');
    const xml = useSceneStore.getState().copySelectedAsXml()!;

    useSceneStore.getState().pasteEntitiesFromXml(xml, { x: 0, y: 0 });
    const [first] = useSceneStore.getState().selectedUIDs;
    useSceneStore.getState().pasteEntitiesInPlace(xml);
    const [second] = useSceneStore.getState().selectedUIDs;

    const uids = useSceneStore.getState().scene.entities.map(e => e.editorEntityUID);
    expect(first).not.toBe('src');
    expect(second).not.toBe('src');
    expect(second).not.toBe(first);
    expect(new Set(uids).size).toBe(uids.length);
    // The original keeps its refs.
    const user = useSceneStore.getState().scene.entities.find(e => e.editorEntityUID === 'user')!;
    expect(user.customData[0]).toMatchObject({ refEditorUID: 'src', value: '5' });
  });

  it('keeps an internal ref when copying both entities across scenes', () => {
    loadAndReset(SCENE_1_XML);
    useSceneStore.getState().setSelection(['src', 'user']);
    const xml = useSceneStore.getState().copySelectedAsXml()!;

    loadAndReset(SCENE_2_XML);
    expect(useSceneStore.getState().pasteEntitiesFromXml(xml, { x: 0, y: 0 })).toBe(true);

    const entities = useSceneStore.getState().scene.entities;
    const pastedSrc = entities.find(e => e.editorEntityUID !== 'other' && e.entityName === 'src.ent')!;
    const pastedUser = entities.find(e => e.editorEntityUID !== 'other' && e.entityName === 'user.ent')!;
    expect(pastedUser.customData[0].refEditorUID).toBe(pastedSrc.editorEntityUID);
    expect(pastedUser.customData[0].value).toBe(String(pastedSrc.id));
  });
});
