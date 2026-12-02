import { describe, expect, it } from 'vitest';
import { parseCharacter } from '../parseCharacter';

describe('parseCharacter', () => {
  it('ends a property value at the end of its line when semicolon is missing', () => {
    const input = 'character {\n  name = Duck;\n  scale = 0.5\n  level = 3;\n}';
    expect(parseCharacter(input)).toEqual([
      { name: 'character', properties: { name: 'Duck', scale: 0.5, level: 3 } },
    ]);
  });

  it('handles CRLF line endings identically', () => {
    const input = 'character {\n  name = Duck;\n  scale = 0.5\n  level = 3;\n}'.replace(/\n/g, '\r\n');
    expect(parseCharacter(input)).toEqual([
      { name: 'character', properties: { name: 'Duck', scale: 0.5, level: 3 } },
    ]);
  });

  it('parses multiple properties on one line and multiple blocks', () => {
    const input = 'character {\n  a = 1; b = two;\n  last = 7 }\nother{x=1;}';
    expect(parseCharacter(input)).toEqual([
      { name: 'character', properties: { a: 1, b: 'two', last: 7 } },
      { name: 'other', properties: { x: 1 } },
    ]);
  });

  it('ignores single-line and block comments', () => {
    const input =
      'character {\n  // hairSprite = old;\n  hairSprite = hair_a; // note\n  /* level = 9; */\n  keepClassHelm = false;\n}';
    expect(parseCharacter(input)).toEqual([
      { name: 'character', properties: { hairSprite: 'hair_a', keepClassHelm: false } },
    ]);
  });

  it('keeps the last value when a property is repeated', () => {
    const input = 'character {\n  scale = 0.5;\n  scale = 0.9;\n}';
    const result = parseCharacter(input);
    expect(result[0]?.properties.scale).toBe(0.9);
  });
});
