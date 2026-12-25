import type { Rgb } from './hsv';

/** 0xRRGGBB as `#rrggbb`. */
export function intToHex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/** 8-bit channels as `#rrggbb`. */
export function bytesToHex(r: number, g: number, b: number): string {
  return intToHex((r << 16) | (g << 8) | b);
}

/** Channels in 0..1 as `#rrggbb`; values outside the range are clamped. */
export function rgbToHex({ r, g, b }: Rgb): string {
  const toByte = (value: number) => Math.min(255, Math.max(0, Math.round(value * 255)));
  return bytesToHex(toByte(r), toByte(g), toByte(b));
}

/** Accepts exactly six hex digits, with or without `#`. */
export function isHexColor(text: string): boolean {
  return /^#?[0-9a-f]{6}$/i.test(text);
}

/** `#rrggbb` as channels in 0..1, rounded to 4 decimals. */
export function hexToRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  const channel = (shift: number) => Number((((value >> shift) & 255) / 255).toFixed(4));
  return { r: channel(16), g: channel(8), b: channel(0) };
}
