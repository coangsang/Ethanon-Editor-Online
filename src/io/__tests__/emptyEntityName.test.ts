import { describe, expect, it } from 'vitest';
import type { EntityInstance, SceneData } from '../../types';
import { serializeScene } from '../serializeScene';
import { serializePrefab } from '../serializePrefab';
import { serializeClipboardEntities } from '../clipboardEntities';
import { parseScene } from '../parseScene';

const SCENE_PROPERTIES: SceneData['properties'] = {
  ambient: { r: 0.5, g: 0.5, b: 0.5 },
  lightIntensity: 2,
  zAxisDirection: { x: 0, y: -1 },
  parallaxIntensity: 3,
};

function makeEntity(entityName: string): EntityInstance {
  return {
    id: 1,
    entityName,
    editorEntityName: 'Display Name',
    editorEntityUID: 'uid-1',
    position: { x: 10, y: 20, z: 0 },
    angle: 0,
    spriteFrame: 0,
    hide: false,
    flipX: false,
    flipY: false,
    customData: [],
  };
}

describe('empty EntityName fallback on save', () => {
  it.each(['', '   '])('writes "(unnamed)" in a scene when the name is %j', name => {
    const entity = makeEntity(name);
    const xml = serializeScene({ properties: SCENE_PROPERTIES, entities: [entity] });

    expect(xml).toContain('<EntityName>(unnamed)</EntityName>');
    expect(xml).not.toContain('<EntityName/>');
  });

  it.each(['', '   '])('writes "(unnamed)" in a prefab when the name is %j', name => {
    const entity = makeEntity(name);
    const xml = serializePrefab(entity, [entity], { mode: 'keepReference' });

    expect(xml).toContain('<EntityName>(unnamed)</EntityName>');
    expect(xml).not.toContain('<EntityName/>');
  });

  it('writes "(unnamed)" when copying an unnamed entity to the clipboard', () => {
    const entity = makeEntity('');
    const xml = serializeClipboardEntities([entity], new Set(['uid-1']));

    expect(xml).toContain('<EntityName>(unnamed)</EntityName>');
  });

  it('keeps a non-empty name unchanged', () => {
    const entity = makeEntity('chest');
    const sceneXml = serializeScene({ properties: SCENE_PROPERTIES, entities: [entity] });
    const prefabXml = serializePrefab(entity, [entity], { mode: 'keepReference' });

    expect(sceneXml).toContain('<EntityName>chest</EntityName>');
    expect(prefabXml).toContain('<EntityName>chest</EntityName>');
  });

  it('does not change the entity in memory, and reloads with the fallback name', () => {
    const entity = makeEntity('');
    const xml = serializeScene({ properties: SCENE_PROPERTIES, entities: [entity] });

    expect(entity.entityName).toBe('');
    expect(parseScene(xml).entities[0].entityName).toBe('(unnamed)');
  });
});
