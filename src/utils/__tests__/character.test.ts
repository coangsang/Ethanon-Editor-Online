import { describe, expect, it } from 'vitest';
import type { EntityInstance, ProjectCharacterEntry } from '../../types';
import {
  CHARACTER_RENDER_ENTITY_NAME_SET,
  getCharacterEntityInfo,
} from '../character';

describe('character utils', () => {
  const entity = {
    entityName: 'character_spawn',
    editorEntityUID: 'u1',
    customData: [{ name: 'fileName', type: 'string', value: 'npcs/enemies/Alien.character' }],
  } as unknown as EntityInstance;

  it('finds character info through the cached index', () => {
    const characters: ProjectCharacterEntry[] = [
      {
        name: 'alien.character',
        relativePath: 'enemies/alien.character',
        handle: {} as never,
        objects: [{ name: 'character', properties: { name: 'Alien X' } }],
      },
    ];

    const info = getCharacterEntityInfo(entity, characters);
    expect(info.found).toBe(true);
    expect(info.name).toBe('Alien X');
  });

  it('returns fallback info when character is not found', () => {
    const info = getCharacterEntityInfo(entity, []);
    expect(info.found).toBe(false);
    expect(info.name).toBe('Alien');
  });

  it('exposes CHARACTER_RENDER_ENTITY_NAME_SET for membership checks', () => {
    expect(CHARACTER_RENDER_ENTITY_NAME_SET.has('character_spawn')).toBe(true);
    expect(CHARACTER_RENDER_ENTITY_NAME_SET.has('character_spawn_x')).toBe(false);
  });
});
