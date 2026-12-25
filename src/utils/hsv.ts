export type Rgb = { r: number; g: number; b: number };
/** Hue in degrees (0..360), saturation and value in 0..1. */
export type Hsv = { h: number; s: number; v: number };

/** RGB channels in 0..1, rounded to 4 decimals. */
export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const channel = (offset: number) => {
    const k = (offset + h / 60) % 6;
    return Number((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))).toFixed(4));
  };
  return { r: channel(5), g: channel(3), b: channel(1) };
}

/** Grays have no hue and black has no saturation; both come back as 0. */
export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let h = 0;
  if (delta > 0) {
    if (max === r) h = ((g - b) / delta + 6) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
  }
  return { h: h * 60, s: max > 0 ? delta / max : 0, v: max };
}

/** Equal up to 8-bit rounding, so a color still matches after it was stored as 0xRRGGBB. */
export function isSameRgb(a: Rgb, b: Rgb): boolean {
  return Math.abs(a.r - b.r) < 0.003 && Math.abs(a.g - b.g) < 0.003 && Math.abs(a.b - b.b) < 0.003;
}
