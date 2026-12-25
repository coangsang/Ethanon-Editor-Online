import { describe, expect, it } from 'vitest';
import { bytesToHex, hexToRgb, intToHex, isHexColor, rgbToHex } from '../hexColor';

describe('hex colors', () => {
  it('pads short values', () => {
    expect(intToHex(0xff)).toBe('#0000ff');
    expect(bytesToHex(0, 10, 255)).toBe('#000aff');
  });

  it('clamps channels outside 0..1', () => {
    expect(rgbToHex({ r: 2, g: -1, b: 0.5 })).toBe('#ff0080');
  });

  it('parses with or without #', () => {
    expect(hexToRgb('#336699')).toEqual({ r: 0.2, g: 0.4, b: 0.6 });
    expect(hexToRgb('336699')).toEqual({ r: 0.2, g: 0.4, b: 0.6 });
  });

  it.each([['#336699', true], ['336699', true], ['#33669', false], ['#3366999', false], ['33669g', false]])('validates %s', (text, valid) => {
    expect(isHexColor(text)).toBe(valid);
  });
});
