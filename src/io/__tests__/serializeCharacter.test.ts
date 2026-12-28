import { describe, expect, it } from 'vitest';
import type { CharacterObject } from '../../types';
import { parseCharacter } from '../parseCharacter';
import { serializeCharacter } from '../serializeCharacter';

const SOURCE = `character
{
	name = Spider;
	speed = 5.0;
	scale = 0.5

	facts = dodge:true\\;cooldown:1800;
	speed = 5.0;
}

equippedItem0
{
	reference = Fang;
}

EOF____
`;

function edit(source: string, patch: (objects: CharacterObject[]) => CharacterObject[]) {
  const objects = parseCharacter(source);
  return serializeCharacter(source, objects, patch(objects));
}

const withProperties = (patch: Record<string, string | number | undefined>) => ([character, ...rest]: CharacterObject[]) => {
  const properties = Object.fromEntries(Object.entries({ ...character.properties, ...patch }).filter(([, value]) => value !== undefined));
  return [{ ...character, properties } as CharacterObject, ...rest];
};

describe('serializeCharacter', () => {
  it.each(['\n', '\r\n'])('returns an unedited file without comments byte for byte (%j)', newline => {
    const source = SOURCE.replace(/\n/g, newline);
    expect(edit(source, objects => objects)).toBe(source);
  });

  it('drops comments but keeps the rest as written', () => {
    const commented = SOURCE
      .replace('\tscale', '\t//speed = 9;\n\tscale')
      .replace('Fang;', 'Fang; // note')
      .replace('EOF', '/* end */EOF');
    expect(edit(commented, objects => objects)).toBe(SOURCE);
  });

  it('changes only the edited values, everywhere they are repeated', () => {
    expect(edit(SOURCE, withProperties({ speed: 6.5, scale: 2 })))
      .toBe(SOURCE.replace(/speed = 5\.0;/g, 'speed = 6.5;').replace('scale = 0.5', 'scale = 2;'));
  });

  it('adds new properties and removes unset or empty ones', () => {
    expect(edit(SOURCE, withProperties({ facts: undefined, name: ' ', eyeSprite: 'eyeEvil' })))
      .toBe(SOURCE.replace('\tname = Spider;\n', '').replace(/\tfacts.*\n/, '').replace('speed = 5.0;\n}', 'speed = 5.0;\n\teyeSprite = eyeEvil;\n}'));
  });

  it('adds and removes blocks before the end marker', () => {
    expect(edit(SOURCE, objects => [...objects, { name: 'equippedItem1', properties: { reference: 'Axe', stackSize: 1 } }]))
      .toBe(SOURCE.replace('Fang;\n}', 'Fang;\n}\n\nequippedItem1\n{\n\treference = Axe;\n\tstackSize = 1;\n}'));
    expect(edit(SOURCE, objects => objects.slice(0, 1))).toBe(SOURCE.replace(/equippedItem0[^}]*}\n\n/, ''));
  });

  it('escapes semicolons and rejects text the format cannot hold', () => {
    const text = edit(SOURCE, withProperties({ name: 'a;b' }));
    expect(text).toContain('name = a\\;b;');
    expect(parseCharacter(text)[0].properties.name).toBe('a;b');
    expect(parseCharacter(text)[0].properties.facts).toBe('dodge:true;cooldown:1800');
    for (const name of ['a}b', 'a//b', 'a/*b', 'a\\']) {
      expect(() => edit(SOURCE, withProperties({ name }))).toThrow('"name" cannot contain');
    }
  });
});
