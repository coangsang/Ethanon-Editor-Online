import { describe, expect, it } from 'vitest';
import type { EntityInstance, EntityTemplate, ProjectCharacterEntry, ProjectItemEntry } from '../../types';
import { resolveEntityTemplate } from '../../utils/entityTemplate';
import type { CharacterRenderField } from '../../utils/entityCustomRenderSettings';
import { getEntityCustomLabel, getEntityCustomRenderer, resolveEntityRenderTemplate, getCharacterOverlayLayers } from '../entityCustomRender';
import { findItemSprite, getCharacterBodySprite, getCharacterEquippedItems, getCharacterEntityInfo, type CharacterEntityInfo } from '../../utils/character';

function entity(entityName: string, customData: EntityInstance['customData'] = []): EntityInstance {
  return {
    id: 1,
    entityName,
    editorEntityUID: 'uid-1',
    position: { x: 0, y: 0, z: 0 },
    angle: 0,
    spriteFrame: 0,
    hide: false,
    flipX: false,
    flipY: false,
    customData,
  };
}

const PATH = 'npcs/enemies/blood-priest.character';
const fileName = [{ type: 'string', name: 'fileName', value: PATH }];
/** The project has the file, but it declares no name, so the label is its base name. */
const unnamed = () => ({ characters: [character('enemies/blood-priest.character', [])] });

function character(relativePath: string, objects: ProjectCharacterEntry['objects']): ProjectCharacterEntry {
  return {
    name: relativePath.split('/').pop() ?? relativePath,
    relativePath,
    handle: {} as ProjectCharacterEntry['handle'],
    objects,
  };
}

describe('character resistance', () => {
  it.each([undefined, true, '40', 2.5, NaN, Infinity])('ignores absent or non-integer resistance %s', resistance => {
    const characters = [character('enemies/blood-priest.character', [
      { name: 'character', properties: { resistance: resistance as number } },
    ])];
    expect(getCharacterEntityInfo(entity('character_spawn', fileName), characters)?.resistance).toBeNull();
  });

  it.each([0, 40, 50, 41])('reads integer resistance %s from the character block', resistance => {
    const characters = [character('enemies/blood-priest.character', [
      { name: 'other', properties: { resistance: 999 } },
      { name: 'character', properties: { resistance } },
    ])];
    expect(getCharacterEntityInfo(entity('character_spawn', fileName), characters)?.resistance).toBe(resistance);
  });
});

describe('entity custom render registry', () => {
  it('uses character.properties.name from the existing character file', () => {
    const characters = [
      character('enemies/blood-priest.character', [
        { name: 'character', properties: { name: 'Blood Priest' } },
      ]),
    ];
    expect(getEntityCustomLabel(entity('character_spawn', fileName), { characters })).toBe('Blood Priest');
  });

  it('returns no label when the character file is not in the project', () => {
    expect(getEntityCustomLabel(entity('character_spawn', fileName), { characters: [] })).toBeNull();
    expect(getEntityCustomLabel(entity('character_spawn', fileName))).toBeNull();
    const missing = [{ type: 'string', name: 'fileName', value: 'npcs/allies/none.character' }];
    expect(getEntityCustomLabel(entity('spider_egg', missing), unnamed())).toBeNull();
  });

  it('falls back to the file base name when the file has no character name', () => {
    const noName = [character('enemies/blood-priest.character', [{ name: 'character', properties: { hp: 5 } }])];
    const noObject = [character('enemies/blood-priest.character', [])];
    expect(getEntityCustomLabel(entity('character_spawn', fileName), { characters: noName })).toBe('blood-priest');
    expect(getEntityCustomLabel(entity('character_spawn', fileName), { characters: noObject })).toBe('blood-priest');
  });

  it('renders character_air_attack like character_spawn', () => {
    expect(getEntityCustomLabel(entity('character_air_attack', fileName), unnamed())).toBe('blood-priest');
    expect(getEntityCustomRenderer('character_air_attack')).toBe(getEntityCustomRenderer('character_spawn'));
    expect(getEntityCustomRenderer('character_air_attack.ent')).toBeNull();
  });

  it('matches the entity name exactly, so a .ent variant needs its own entry', () => {
    expect(getEntityCustomRenderer('character_spawn.ent')).toBe(getEntityCustomRenderer('character_spawn'));
    expect(getEntityCustomLabel(entity('character_spawn.ent', fileName), unnamed())).toBe('blood-priest');
    expect(getEntityCustomRenderer('character_air_attack.ent')).toBeNull();
    expect(getEntityCustomLabel(entity('character_air_attack.ent', fileName), unnamed())).toBeNull();
  });

  it('supports the other game spawner names that carry a character fileName', () => {
    for (const name of [
      'character_spawn_bat',
      'swamp_monster_spawn',
      'swamp_monster_spawn.ent',
      'utree_mushroom_spitter_spawn.ent',
      'utree_mush_vacuum_spawn.ent',
      'spawn_random_minion.ent',
      'spider_egg.ent',
      'miniboss_spawn',
    ]) {
      expect(getEntityCustomLabel(entity(name, fileName), unnamed()), name).toBe('blood-priest');
    }
  });

  it('leaves spawners without a character fileName unsupported', () => {
    for (const name of ['character_spawn_list', 'spawn_character_if_fact_is_true', 'spawn_trainer_level_select_dungeon24']) {
      expect(getEntityCustomRenderer(name), name).toBeNull();
    }
  });

  it('ignores prototype keys and unrelated entities', () => {
    expect(getEntityCustomRenderer('constructor')).toBeNull();
    expect(getEntityCustomLabel(entity('other', fileName), unnamed())).toBeNull();
  });

  it('returns no label when fileName is missing or blank', () => {
    expect(getEntityCustomLabel(entity('character_spawn'))).toBeNull();
    expect(getEntityCustomLabel(entity('character_spawn', [{ type: 'string', name: 'fileName', value: '  ' }]))).toBeNull();
  });

  it('only accepts a fileName that names a .character file', () => {
    const labelFor = (value: string) =>
      getEntityCustomLabel(entity('spider_egg', [{ type: 'string', name: 'fileName', value }]), {
        characters: [character('enemies/spider.character', [])],
      });
    expect(labelFor('none')).toBeNull();
    expect(labelFor('Silver Axe')).toBeNull();
    expect(labelFor('npcs/enemies/spider.ent')).toBeNull();
    expect(labelFor('npcs/enemies/Spider.CHARACTER')).toBe('Spider');
  });
});

describe('character_spawn body sprite override', () => {
  const characters = [
    character('enemies/blood-priest.character', [
      { name: 'character', properties: { name: 'Blood Priest', bodySprite: 'entities/priest_body.png' } },
    ]),
  ];
  const urls = { 'entities/priest_body.png': 'blob:priest' };
  const spawn = entity('character_spawn', fileName);

  it('replaces the sprite with bodySprite and renders only the first frame', () => {
    const t = resolveEntityRenderTemplate(spawn, {}, { characters, templateImageUrls: urls });
    expect(t?.spriteFile).toBe('entities/priest_body.png');
    expect(t?.spriteCut).toEqual({ x: 1, y: 1 });
    expect(t?.renderFirstFrameOnly).toBe(true);
    expect(t?.scale).toEqual({ x: 1, y: 1 });
  });

  it('uses the entity template spriteCut when the body sprite has no atlas', () => {
    const cut = { name: 'character_spawn', spriteFile: 'x.png', spriteCut: { x: 4, y: 2 }, type: 'horizontal', pivotAdjust: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, parallaxIntensity: 1 } as const;
    const e = { ...spawn, inlineEntityData: { FileName: 'character_spawn.ent' } };
    const templates = { 'character_spawn.ent': cut, character_spawn: cut };
    const noAtlas = resolveEntityRenderTemplate(e, templates, { characters, templateImageUrls: urls, templateAtlases: {} });
    expect(noAtlas?.spriteCut).toEqual({ x: 4, y: 2 });
    const atlas = { frames: [{ x: 0, y: 0, width: 1, height: 1 }] } as never;
    const withAtlas = resolveEntityRenderTemplate(e, templates, { characters, templateImageUrls: urls, templateAtlases: { 'entities/priest_body.png': atlas } });
    expect(withAtlas?.spriteCut).toEqual({ x: 1, y: 1 });
  });

  it('ignores the entity template scale for the body sprite', () => {
    const scaled = { name: 'character_spawn', spriteFile: 'x.png', spriteCut: { x: 1, y: 1 }, type: 'horizontal', pivotAdjust: { x: 0, y: 0 }, scale: { x: 3, y: 3 }, parallaxIntensity: 1 } as const;
    const e = { ...spawn, inlineEntityData: { FileName: 'character_spawn.ent' } };
    const t = resolveEntityRenderTemplate(e, { 'character_spawn.ent': scaled, character_spawn: scaled }, { characters, templateImageUrls: urls });
    expect(t?.scale).toEqual({ x: 1, y: 1 });  });

  it('keeps the original template when bodySprite is absent or its image is missing', () => {
    const noBody = [character('enemies/blood-priest.character', [{ name: 'character', properties: { name: 'X' } }])];
    expect(resolveEntityRenderTemplate(spawn, {}, { characters: noBody, templateImageUrls: urls })).toBeNull();
    expect(resolveEntityRenderTemplate(spawn, {}, { characters, templateImageUrls: { 'entities/other.png': 'blob:other' } })).toBeNull();
    expect(resolveEntityRenderTemplate(spawn, {}, { characters: [], templateImageUrls: urls })).toBeNull();
  });

  it('does not override other entity names, including unlisted .ent variants', () => {
    const ctx = { characters, templateImageUrls: urls };
    expect(resolveEntityRenderTemplate(entity('character_air_attack.ent', fileName), {}, ctx)).toBeNull();
  });
});

describe('findItemSprite', () => {
  const item = (name: string, objects: { name: string; properties: Record<string, string> }[]) => ({
    name,
    relativePath: name,
    handle: {} as ProjectItemEntry['handle'],
    objects,
  });

  it('prefers npc-head.enml and returns the item sprite', () => {
    const items = [
      item('a-other.enml', [{ name: 'alien0', properties: { sprite: 'other.png' } }]),
      item('npc-head.enml', [{ name: 'alien0', properties: { sprite: 'hair_6.png' } }]),
    ];
    expect(findItemSprite('alien0', items)).toBe('hair_6.png');
    expect(findItemSprite('missing', items)).toBeNull();
    expect(findItemSprite('alien0', [items[0]])).toBe('other.png');
  });

  it('applies the npc-head.enml order to equipped item references too', () => {
    const items = [
      item('a-other.enml', [{ name: 'armorA', properties: { name: 'leather', type: 'armor', sprite: 'other.png' } }]),
      item('npc-head.enml', [{ name: 'armorB', properties: { name: 'leather', type: 'armor', sprite: 'head.png' } }]),
    ];
    const equipped = getCharacterEquippedItems([{ name: 'equippedItem0', properties: { reference: 'leather' } }], items);
    expect(equipped.map(e => e.sprite)).toEqual(['head.png']);
    // The cached search order belongs to each items array, not shared between them.
    expect(getCharacterEquippedItems([{ name: 'equippedItem0', properties: { reference: 'leather' } }], [items[0]])
      .map(e => e.sprite)).toEqual(['other.png']);
  });
});

describe('getCharacterBodySprite', () => {
  it('reads the trimmed bodySprite of the exact `character` block, like the viewport', () => {
    expect(getCharacterBodySprite([{ name: 'character', properties: { bodySprite: ' body.png ' } }])).toBe('body.png');
    expect(getCharacterBodySprite([{ name: 'Character', properties: { bodySprite: 'body.png' } }])).toBeNull();
    expect(getCharacterBodySprite([{ name: 'character', properties: { bodySprite: '  ' } }])).toBeNull();
    expect(getCharacterBodySprite(undefined)).toBeNull();
  });
});

describe('getCharacterEntityInfo eyes', () => {
  const eyes = (properties: Record<string, unknown>) => [{
    name: 'body-eye.enml',
    relativePath: 'body-eye.enml',
    handle: {} as ProjectItemEntry['handle'],
    objects: [{ name: 'kingsEyes', properties: { sprite: 'eyeKing.png', ...properties } }],
  }];
  const characters = [character(PATH, [{ name: 'character', properties: { eyeSprite: 'kingsEyes' } }])];
  const target = entity('character_spawn', fileName);

  const addTemplate = (blendMode: number) => ({
    'character_body_part_add.ent': { name: 'character_body_part_add', blendMode } as EntityTemplate,
  });

  it('takes the eye blend mode from the equipEntity template', () => {
    const items = eyes({ equipEntity: 'character_body_part_add.ent' });
    const info = getCharacterEntityInfo(target, characters, items, addTemplate(1));
    expect(info?.eyeSprite).toBe('eyeKing.png');
    expect(info?.eyeBlendMode).toBe(1);
    expect(getCharacterEntityInfo(target, characters, items, addTemplate(4))?.eyeBlendMode).toBe(4);
  });

  it('keeps normal blending when the template is normal, missing, or there is no equipEntity', () => {
    const items = eyes({ equipEntity: 'character_body_part_add.ent' });
    expect(getCharacterEntityInfo(target, characters, items, addTemplate(0))?.eyeBlendMode).toBeUndefined();
    expect(getCharacterEntityInfo(target, characters, items, {})?.eyeBlendMode).toBeUndefined();
    expect(getCharacterEntityInfo(target, characters, eyes({}), addTemplate(1))?.eyeBlendMode).toBeUndefined();
  });
});

describe('getCharacterEquippedItems', () => {
  it('returns armor/artifact/weapon slots in slot order', () => {
    const objects = [
      { name: 'character', properties: { name: 'X' } },
      { name: 'equippedItem1', properties: { name: 'Zombie Bite', type: 'weapon', sprite: 'none' } },
      { name: 'equippedItem0', properties: { name: 'Zombie Set', type: 'armor', sprite: 'armor_leather_0b.png' } },
      { name: 'equippedItem2', properties: { name: 'Ring', type: 'Artifact', sprite: 'ring.png' } },
      { name: 'equippedItem3', properties: { type: 'armor', sprite: 'x.png' } },
    ];
    expect(getCharacterEquippedItems(objects)).toEqual([
      { slot: 'equippedItem0', typeLabel: 'Armor', name: 'Zombie Set', sprite: 'armor_leather_0b.png' },
      { slot: 'equippedItem1', typeLabel: 'Weapon', name: 'Zombie Bite', sprite: null, equip: { angle: 0, offsetX: -40, offsetY: 0 } },
      { slot: 'equippedItem2', typeLabel: 'Artifact', name: 'Ring', sprite: 'ring.png' },
    ]);
  });

  it('skips unsupported types and handles undefined input', () => {
    expect(getCharacterEquippedItems([{ name: 'equippedItem0', properties: { name: 'Hat', type: 'head', sprite: 'h.png' } }])).toEqual([]);
    expect(getCharacterEquippedItems(undefined)).toEqual([]);
  });
});

describe('getCharacterEquippedItems reference', () => {
  const items = [{
    name: 'weapon-staff-1.enml',
    relativePath: 'weapon-staff-1.enml',
    handle: {} as ProjectItemEntry['handle'],
    objects: [
      { name: 'item2', properties: { name: 'Nature Staff', type: 'weapon', sprite: 'staff_1.png', equippedAngle: -25, equipOffsetX: -28, equipOffsetY: 6 } },
    ],
  }];

  it('resolves an equippedItem reference to the .enml item', () => {
    const objects = [{ name: 'equippedItem0', properties: { reference: 'Nature Staff', stackSize: 1 } }];
    expect(getCharacterEquippedItems(objects, items)).toEqual([
      { slot: 'equippedItem0', typeLabel: 'Weapon', name: 'Nature Staff', sprite: 'staff_1.png', equip: { angle: -25, offsetX: -28, offsetY: 6 } },
    ]);
  });

  it('lets properties written in the block override the referenced item', () => {
    const objects = [{ name: 'equippedItem0', properties: { reference: 'Nature Staff', sprite: 'custom.png' } }];
    expect(getCharacterEquippedItems(objects, items)[0].sprite).toBe('custom.png');
  });

  it('skips a reference that is not found', () => {
    const objects = [{ name: 'equippedItem0', properties: { reference: 'Missing' } }];
    expect(getCharacterEquippedItems(objects, items)).toEqual([]);
    expect(getCharacterEquippedItems(objects)).toEqual([]);
  });
});

describe('getCharacterEquippedItems weapon equip', () => {
  const weapon = (properties: Record<string, unknown>) => getCharacterEquippedItems([
    { name: 'equippedItem0', properties: { name: 'W', type: 'weapon', sprite: 'w.png', ...properties } },
  ]);

  it('parses equippedAngle, equipOffsetX and equipOffsetY', () => {
    expect(weapon({ equippedAngle: -20, equipOffsetX: -36, equipOffsetY: -4 })[0].equip).toEqual({ angle: -20, offsetX: -36, offsetY: -4 });
  });

  it('parses numeric strings', () => {
    expect(weapon({ equippedAngle: '-20.0', equipOffsetX: -36, equipOffsetY: -4 })[0].equip).toEqual({ angle: -20, offsetX: -36, offsetY: -4 });
  });

  it('falls back to defaults for missing values', () => {
    expect(weapon({ equippedAngle: 15 })[0].equip).toEqual({ angle: 15, offsetX: -40, offsetY: 0 });
  });

  it('falls back to the default for non-numeric values', () => {
    expect(weapon({ equipOffsetX: 'abc' })[0].equip?.offsetX).toBe(-40);
  });

  it('gives non-weapon items no equip', () => {
    const [armor] = getCharacterEquippedItems([
      { name: 'equippedItem0', properties: { name: 'A', type: 'armor', sprite: 'a.png', equippedAngle: 10 } },
    ]);
    expect(armor.equip).toBeUndefined();
  });
});

describe('getCharacterEntityInfo bodyColor', () => {
  const colorOf = (bodyColor?: unknown) => getCharacterEntityInfo(
    entity('character_spawn', fileName),
    [character('enemies/blood-priest.character', [{ name: 'character', properties: { name: 'X', bodySprite: 'body.png', ...(bodyColor === undefined ? {} : { bodyColor }) } }])],
  )?.bodyColor;

  it('keeps the low 24 bits (RGB) and drops alpha', () => {
    expect(colorOf(4284590503)).toBe(0x61a9a7);
    expect(colorOf('4284590503')).toBe(0x61a9a7);
    expect(colorOf(16774355)).toBe(0xfff4d3);
  });

  it('reads a signed 32-bit color like its uint form', () => {
    // 0xFF61A9A7 as a signed int is -10376793.
    expect(colorOf(-10376793)).toBe(0x61a9a7);
    expect(colorOf(-1)).toBeNull();
  });

  it('is null when absent, invalid, or white (no tint)', () => {
    expect(colorOf()).toBeNull();
    expect(colorOf('abc')).toBeNull();
    expect(colorOf(0)).toBeNull();
    expect(colorOf('0')).toBeNull();
    expect(colorOf(16777215)).toBeNull();
    expect(colorOf(4294967295)).toBeNull();
  });
});

describe('getCharacterEntityInfo keepClassHelm', () => {
  const infoFor = (properties: Record<string, unknown>) => getCharacterEntityInfo(
    entity('character_spawn', fileName),
    [character('enemies/blood-priest.character', [{ name: 'character', properties: { name: 'X', ...properties } }])],
  );

  it('is false for boolean false and the string false', () => {
    expect(infoFor({ keepClassHelm: false })?.keepClassHelm).toBe(false);
    expect(infoFor({ keepClassHelm: 'false' })?.keepClassHelm).toBe(false);
  });

  it('is true when absent or true', () => {
    expect(infoFor({})?.keepClassHelm).toBe(true);
    expect(infoFor({ keepClassHelm: true })?.keepClassHelm).toBe(true);
  });
});

describe('getCharacterEntityInfo eyeColor', () => {
  const colorOf = (eyeColor: unknown) => getCharacterEntityInfo(
    entity('character_spawn', fileName),
    [character(PATH, [
      { name: 'other', properties: { eyeColor: 4278255360 } },
      { name: 'character', properties: { eyeColor } },
    ])],
  )?.eyeColor;

  it('reads RGB from the character object and drops alpha, like bodyColor', () => {
    expect(colorOf(4294901760)).toBe(0xff0000);
    expect(colorOf('4294901760')).toBe(0xff0000);
    expect(colorOf(4278190080)).toBe(0x000000);
  });

  it.each([undefined, null, '', 'invalid', Infinity, 0, '0', 4294967295, 0xffffff])(
    'uses no eye tint for unset, invalid, or white values (%s)',
    value => expect(colorOf(value)).toBeNull(),
  );

  it('carries eye tint and blend mode into the render template independently of bodyColor', () => {
    const rendered = resolveEntityRenderTemplate(entity('character_spawn', fileName), {}, {
      characters: [character(PATH, [{ name: 'character', properties: {
        bodySprite: 'body.png', bodyColor: 4284590503,
        eyeSprite: 'eyes', eyeColor: 4294901760,
      } }])],
      items: [{
        name: 'body-eye.enml', relativePath: 'body-eye.enml',
        handle: {} as ProjectItemEntry['handle'],
        objects: [{ name: 'eyes', properties: { sprite: 'eyes.png', equipEntity: 'eye.ent' } }],
      }],
      templates: { 'eye.ent': { blendMode: 1 } as EntityTemplate },
      templateImageUrls: { 'body.png': 'blob:body', 'eyes.png': 'blob:eyes' },
    });
    expect(rendered?.compositeBaseColor).toBe(0x61a9a7);
    expect(rendered?.compositeLayers).toEqual([
      { spriteFile: 'eyes.png', spriteCut: { x: 1, y: 1 }, color: 0xff0000, blendMode: 1 },
    ]);
  });
});

describe('getCharacterEquippedItems headlessAlternativeSprite', () => {
  const armor = (properties: Record<string, unknown>) => getCharacterEquippedItems([
    { name: 'equippedItem0', properties: { name: 'Santa Claus', type: 'armor', sprite: 'armor_christmas_2022_A.png', ...properties } },
  ])[0];

  it('carries a headless alternative sprite', () => {
    expect(armor({ headlessAlternativeSprite: 'armor_christmas_2022_B.png' }).headlessAlternativeSprite).toBe('armor_christmas_2022_B.png');
  });

  it('omits the key when the value is none', () => {
    const item = armor({ headlessAlternativeSprite: 'none' });
    expect(item.headlessAlternativeSprite).toBeUndefined();
    expect(item).not.toHaveProperty('headlessAlternativeSprite');
  });
});

describe('getCharacterOverlayLayers', () => {
  const info = (overrides: Partial<CharacterEntityInfo>): CharacterEntityInfo => ({
    fileName: PATH,
    name: 'X',
    bodySprite: 'body.png',
    bodyColor: null,
    hairName: null,
    hairSprite: null,
    eyeName: null,
    eyeSprite: null,
    eyeColor: null,
    threatDetectedSound: null,
    confusedSound: null,
    damageSound: null,
    equippedItems: [],
    found: true,
    keepClassHelm: true,
    resistance: null,
    level: null,
    speed: null,
    jumpImpulse: null,
    scale: null,
    attackMinimumDistance: null,
    fieldOfView: null,
    ...overrides,
  });

  it('blends the eye layer (mode 1) only when eyeBlendMode is set', () => {
    expect(getCharacterOverlayLayers(info({ eyeName: 'kingsEyes', eyeSprite: 'eyeKing.png', eyeBlendMode: 1 })))
      .toEqual([{ spriteFile: 'eyeKing.png', blendMode: 1 }]);
  });

  it('draws eyes right after hair, before the artifact, and keeps them when the hair is hidden', () => {
    const base = {
      hairName: 'hair0',
      hairSprite: 'hair.png',
      eyeName: 'kingsEyes',
      eyeSprite: 'eyeKing.png',
      equippedItems: [{ slot: 'equippedItem0', typeLabel: 'Artifact', name: 'A', sprite: 'artifact.png' }],
    };
    expect(getCharacterOverlayLayers(info(base)))
      .toEqual([{ spriteFile: 'hair.png' }, { spriteFile: 'eyeKing.png' }, { spriteFile: 'artifact.png' }]);
    expect(getCharacterOverlayLayers(info({ ...base, keepClassHelm: false })))
      .toEqual([{ spriteFile: 'eyeKing.png' }, { spriteFile: 'artifact.png' }]);
  });

  it('orders weapon (behind), armor, hair, artifact regardless of slot order', () => {
    const result = getCharacterOverlayLayers(info({
      hairName: 'hair0',
      hairSprite: 'hair.png',
      equippedItems: [
        { slot: 'equippedItem0', typeLabel: 'Weapon', name: 'W', sprite: 'w.png' },
        { slot: 'equippedItem1', typeLabel: 'Artifact', name: 'A', sprite: 'artifact.png' },
        { slot: 'equippedItem2', typeLabel: 'Armor', name: 'R', sprite: 'armor.png' },
      ],
    }));
    expect(result).toEqual([
      { spriteFile: 'w.png', behind: true, spriteCut: { x: 1, y: 1 }, offset: { x: -40, y: 0 }, angle: 0 },
      { spriteFile: 'armor.png' },
      { spriteFile: 'hair.png' },
      { spriteFile: 'artifact.png' },
    ]);
  });

  it('uses the weapon equip offset and angle', () => {
    const result = getCharacterOverlayLayers(info({
      equippedItems: [
        { slot: 'equippedItem0', typeLabel: 'Weapon', name: 'W', sprite: 'w.png', equip: { angle: -20, offsetX: -36, offsetY: -4 } },
      ],
    }));
    expect(result[0]).toEqual({ spriteFile: 'w.png', behind: true, spriteCut: { x: 1, y: 1 }, offset: { x: -36, y: -4 }, angle: -20 });
  });

  it('skips missing sprites', () => {
    expect(getCharacterOverlayLayers(info({ hairName: 'hair0', hairSprite: 'hair.png' }))).toEqual([{ spriteFile: 'hair.png' }]);
  });

  const santaArmor = { slot: 'equippedItem0', typeLabel: 'Armor', name: 'Santa Claus', sprite: 'armor_christmas_2022_A.png', headlessAlternativeSprite: 'armor_christmas_2022_B.png' };

  it('uses the headless armor sprite and keeps hair when keepClassHelm is true', () => {
    expect(getCharacterOverlayLayers(info({ keepClassHelm: true, hairName: 'hair0', hairSprite: 'hair.png', equippedItems: [santaArmor] })))
      .toEqual([{ spriteFile: 'armor_christmas_2022_B.png' }, { spriteFile: 'hair.png' }]);
  });

  it('uses the normal armor sprite and drops hair when keepClassHelm is false', () => {
    expect(getCharacterOverlayLayers(info({ keepClassHelm: false, hairName: 'hair0', hairSprite: 'hair.png', equippedItems: [santaArmor] })))
      .toEqual([{ spriteFile: 'armor_christmas_2022_A.png' }]);
  });

  it('falls back to the armor sprite when it has no headless alternative', () => {
    expect(getCharacterOverlayLayers(info({
      keepClassHelm: true,
      hairName: 'hair0',
      hairSprite: 'hair.png',
      equippedItems: [{ slot: 'equippedItem0', typeLabel: 'Armor', name: 'R', sprite: 'armor.png' }],
    }))).toEqual([{ spriteFile: 'armor.png' }, { spriteFile: 'hair.png' }]);
  });
});

describe('character_spawn composite layers', () => {
  const cut = { name: 'character_spawn', spriteFile: 'x.png', spriteCut: { x: 4, y: 2 }, type: 'horizontal', pivotAdjust: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, parallaxIntensity: 1 } as const;
  const templates = { 'character_spawn.ent': cut, character_spawn: cut };
  const spawn = { ...entity('character_spawn', fileName), inlineEntityData: { FileName: 'character_spawn.ent' } };
  const items: ProjectItemEntry[] = [{
    name: 'npc-head.enml',
    relativePath: 'npc-head.enml',
    handle: {} as ProjectItemEntry['handle'],
    objects: [{ name: 'hair0', properties: { sprite: 'hair.png' } }],
  }];
  const withOverlays = [
    character('enemies/blood-priest.character', [
      { name: 'character', properties: { name: 'Blood Priest', bodySprite: 'body.png', hairSprite: 'hair0' } },
      { name: 'equippedItem0', properties: { name: 'Set', type: 'armor', sprite: 'armor.png' } },
    ]),
  ];
  const urls = { 'body.png': 'blob:body', 'armor.png': 'blob:armor', 'hair.png': 'blob:hair' };

  it('hides the body without restoring the entity sprite or removing overlays', () => {
    const context = { characters: withOverlays, items, templateImageUrls: urls };
    const rendered = resolveEntityRenderTemplate(spawn, templates, {
      ...context, settings: { 'uid-1': { fields: { body: false } } },
    });
    expect(rendered?.spriteFile).toBe('body.png');
    expect(rendered?.compositeBaseHidden).toBe(true);
    expect(rendered?.compositeLayers?.map(layer => layer.spriteFile)).toEqual(['armor.png', 'hair.png']);
    expect(rendered?.scale).toEqual({ x: 1, y: 1 });
    expect(resolveEntityRenderTemplate(spawn, templates, context)?.compositeBaseHidden).toBe(false);
  });

  it.each<[CharacterRenderField, string[]]>([
    ['hair', ['armor.png']],
    ['item:equippedItem0', ['hair.png']],
  ])('hides %s independently without restoring the original sprite', (field, expected) => {
    const rendered = resolveEntityRenderTemplate(spawn, templates, {
      characters: withOverlays, items, templateImageUrls: urls,
      settings: { 'uid-1': { fields: { [field]: false } } },
    });
    expect(rendered?.spriteFile).toBe('body.png');
    expect(rendered?.compositeLayers?.map(layer => layer.spriteFile)).toEqual(expected);
    expect(rendered?.compositeBaseHidden).toBe(false);
  });

  it('turns off the entire custom renderer per entity', () => {
    const context = {
      characters: withOverlays, items, templateImageUrls: urls,
      settings: { 'uid-1': { enabled: false } },
    };
    expect(resolveEntityRenderTemplate(spawn, templates, context)).toEqual(resolveEntityTemplate(spawn, templates));
    expect(getEntityCustomLabel(spawn, context)).toBeNull();
    const another = { ...spawn, editorEntityUID: 'uid-2' };
    expect(resolveEntityRenderTemplate(another, templates, context)?.spriteFile).toBe('body.png');
    expect(getEntityCustomLabel(another, context)).toBe('Blood Priest');
  });

  it('removes custom tints and eye pixels independently', () => {
    const characters = [character('enemies/blood-priest.character', [{
      name: 'character', properties: {
        bodySprite: 'body.png', bodyColor: 0xff0000, eyeSprite: 'eye0', eyeColor: 0x00ff00,
      },
    }])];
    const context = {
      characters,
      items: [{ ...items[0], objects: [{ name: 'eye0', properties: { sprite: 'eyes.png' } }] }],
      templateImageUrls: { ...urls, 'eyes.png': 'blob:eyes' },
    };
    const untinted = resolveEntityRenderTemplate(spawn, templates, {
      ...context, settings: { 'uid-1': { fields: { bodyColor: false, eyeColor: false } } },
    });
    expect(untinted?.compositeBaseColor).toBeUndefined();
    expect(untinted?.compositeLayers).toEqual([{ spriteFile: 'eyes.png', spriteCut: { x: 4, y: 2 } }]);
    const noEyes = resolveEntityRenderTemplate(spawn, templates, {
      ...context, settings: { 'uid-1': { fields: { eyes: false } } },
    });
    expect(noEyes?.compositeLayers).toBeUndefined();
    expect(noEyes?.compositeBaseColor).toBe(0xff0000);
    const defaults = resolveEntityRenderTemplate(spawn, templates, context);
    expect(defaults?.compositeLayers?.[0].color).toBe(0x00ff00);
    expect(defaults?.compositeBaseColor).toBe(0xff0000);
  });

  it('lists armor then hair with the entity template spriteCut', () => {
    const t = resolveEntityRenderTemplate(spawn, templates, { characters: withOverlays, items, templateImageUrls: urls });
    expect(t?.compositeLayers).toEqual([
      { spriteFile: 'armor.png', spriteCut: { x: 4, y: 2 } },
      { spriteFile: 'hair.png', spriteCut: { x: 4, y: 2 } },
    ]);
  });

  it('carries the weapon offset and angle on its composite layer', () => {
    const withWeapon = [
      character('enemies/blood-priest.character', [
        { name: 'character', properties: { name: 'Blood Priest', bodySprite: 'body.png', hairSprite: 'hair0' } },
        { name: 'equippedItem0', properties: { name: 'Set', type: 'armor', sprite: 'armor.png' } },
        { name: 'equippedItem1', properties: { name: 'Sword', type: 'weapon', sprite: 'weapon.png', equippedAngle: -20, equipOffsetX: -36, equipOffsetY: -4 } },
      ]),
    ];
    const t = resolveEntityRenderTemplate(spawn, templates, {
      characters: withWeapon,
      items,
      templateImageUrls: { ...urls, 'weapon.png': 'blob:weapon' },
    });
    const layers = t?.compositeLayers ?? [];
    expect(layers[0]).toEqual({ spriteFile: 'weapon.png', behind: true, spriteCut: { x: 1, y: 1 }, offset: { x: -36, y: -4 }, angle: -20 });
  });

  it('drops overlays whose image is missing', () => {
    const noArmor = { 'body.png': urls['body.png'], 'hair.png': urls['hair.png'] };
    const t = resolveEntityRenderTemplate(spawn, templates, { characters: withOverlays, items, templateImageUrls: noArmor });
    expect(t?.compositeLayers?.map(l => l.spriteFile)).toEqual(['hair.png']);
  });

  it('uses the normal armor and no hair when keepClassHelm is false', () => {
    const santaItems: ProjectItemEntry[] = [{
      name: 'npc-head.enml',
      relativePath: 'npc-head.enml',
      handle: {} as ProjectItemEntry['handle'],
      objects: [{ name: 'femaleCastleGuard0', properties: { sprite: 'hair_guard.png' } }],
    }];
    const santa = [
      character('enemies/blood-priest.character', [
        { name: 'character', properties: { name: 'Santas Minion', bodySprite: 'character_body.png', hairSprite: 'femaleCastleGuard0', keepClassHelm: false } },
        { name: 'equippedItem0', properties: { name: 'Santa Claus', type: 'armor', sprite: 'armor_christmas_2022_A.png', headlessAlternativeSprite: 'armor_christmas_2022_B.png' } },
      ]),
    ];
    const t = resolveEntityRenderTemplate(spawn, templates, {
      characters: santa,
      items: santaItems,
      templateImageUrls: {
        'character_body.png': 'blob:body',
        'armor_christmas_2022_A.png': 'blob:a',
        'armor_christmas_2022_B.png': 'blob:b',
        'hair_guard.png': 'blob:hair',
      },
    });
    expect(t?.compositeLayers?.map(l => l.spriteFile)).toEqual(['armor_christmas_2022_A.png']);
  });

  it('has no compositeLayers when there are no overlays', () => {
    const bodyOnly = [character('enemies/blood-priest.character', [
      { name: 'character', properties: { name: 'X', bodySprite: 'body.png' } },
    ])];
    const t = resolveEntityRenderTemplate(spawn, templates, { characters: bodyOnly, items, templateImageUrls: urls });
    expect(t).not.toBeNull();
    expect(t?.compositeLayers).toBeUndefined();
  });
});

describe('resolveEntityRenderTemplate caching', () => {
  const spawn = entity('character_spawn', fileName);
  const templates: Record<string, EntityTemplate> = {
    character_spawn: {
      name: 'character_spawn',
      spriteFile: 'x.png',
      spriteCut: { x: 1, y: 1 },
      type: 'horizontal',
      pivotAdjust: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      parallaxIntensity: 1,
    },
  };
  const charactersA = [
    character('enemies/blood-priest.character', [
      { name: 'character', properties: { name: 'Blood Priest', bodySprite: 'body_a.png' } },
    ]),
  ];
  const charactersB = [
    character('enemies/blood-priest.character', [
      { name: 'character', properties: { name: 'Blood Priest', bodySprite: 'body_b.png' } },
    ]),
  ];
  const urls = { 'body_a.png': 'blob:a', 'body_b.png': 'blob:b' };

  it('returns the same object for the same context, entity, and templates', () => {
    const ctx = { characters: charactersA, templateImageUrls: urls };
    const first = resolveEntityRenderTemplate(spawn, templates, ctx);
    const second = resolveEntityRenderTemplate(spawn, templates, ctx);
    expect(first).not.toBeNull();
    expect(second).toBe(first);
  });

  it('recomputes when a new context has different characters', () => {
    const ctxA = { characters: charactersA, templateImageUrls: urls };
    const ctxB = { characters: charactersB, templateImageUrls: urls };
    const first = resolveEntityRenderTemplate(spawn, templates, ctxA);
    const second = resolveEntityRenderTemplate(spawn, templates, ctxB);
    expect(first?.spriteFile).toBe('body_a.png');
    expect(second?.spriteFile).toBe('body_b.png');
  });

  it('recomputes when templates is a different object', () => {
    const ctx = { characters: charactersA, templateImageUrls: urls };
    const templatesCopy = { ...templates };
    const first = resolveEntityRenderTemplate(spawn, templates, ctx);
    const second = resolveEntityRenderTemplate(spawn, templatesCopy, ctx);
    expect(second).not.toBe(first);
  });

  it('keeps entities with no custom renderer equal to resolveEntityTemplate', () => {
    const plain = entity('other_entity');
    const plainTemplates: Record<string, EntityTemplate> = {
      other_entity: {
        name: 'other_entity',
        spriteFile: 'plain.png',
        spriteCut: { x: 1, y: 1 },
        type: 'horizontal',
        pivotAdjust: { x: 0, y: 0 },
        scale: { x: 1, y: 1 },
        parallaxIntensity: 1,
      },
    };
    const ctx = { characters: charactersA, templateImageUrls: urls };
    expect(resolveEntityRenderTemplate(plain, plainTemplates, ctx)).toEqual(
      resolveEntityTemplate(plain, plainTemplates),
    );
  });
});
