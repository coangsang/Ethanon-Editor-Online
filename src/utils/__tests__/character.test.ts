import { describe, expect, it } from 'vitest';
import type { EntityInstance, ProjectCharacterEntry } from '../../types';
import { getCharacterItemOptions,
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

describe('getCharacterItemOptions', () => {
  const file = (name: string, objects: { name: string; properties: Record<string, string> }[]) =>
    ({ name, relativePath: name, handle: {} as never, objects });

  it('keeps items that fit, that have a sprite, and that a character file can actually refer to', () => {
    const items = [
      file('a.enml', [
        { name: 'block1', properties: { name: 'Sword', type: 'weapon', sprite: 'a.png' } },
        { name: 'block2', properties: { name: 'No sprite', type: 'weapon' } },
        { name: 'block3', properties: { name: 'Vest', type: 'armor', sprite: 'v.png' } },
      ]),
      file('b.enml', [{ name: 'block4', properties: { name: 'Sword', type: 'weapon', sprite: 'b.png' } }]),
    ];
    expect(getCharacterItemOptions('weapon', items)).toEqual([{ key: 'Sword', file: 'a.enml', sprite: 'a.png' }]);
    expect(getCharacterItemOptions('armor', items).map(option => option.key)).toEqual(['Vest']);
    expect(getCharacterItemOptions('hair', items)).toEqual([]);
  });
});
