import { useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { hsvToRgb, rgbToHsv } from '../utils/hsv';
import type { Hsv, Rgb } from '../utils/hsv';

/** Distance of the hue handle from the center, in percent of the wheel size (middle of the ring). */
const HUE_HANDLE_RADIUS = 44.5;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const isSameRgb = (a: Rgb, b: Rgb) =>
  Math.abs(a.r - b.r) < 0.001 && Math.abs(a.g - b.g) < 0.001 && Math.abs(a.b - b.b) < 0.001;

/** Hue ring around a saturation (x) and brightness (y) square. */
export function ColorWheel({ label, color: rawColor, onChange }: { label: string; color: Rgb; onChange: (rgb: Rgb) => void }) {
  // Scene files can hold channels above 1, which the square cannot show.
  const color = { r: clamp01(rawColor.r), g: clamp01(rawColor.g), b: clamp01(rawColor.b) };
  // Grays and black lose hue or saturation in RGB, so the last picked HSV is kept to hold the handles still.
  const [picked, setPicked] = useState<Hsv>(() => rgbToHsv(color));
  const derived = rgbToHsv(color);
  const hsv = isSameRgb(hsvToRgb(picked), color)
    ? picked
    : { h: derived.s > 0 ? derived.h : picked.h, s: derived.v > 0 ? derived.s : picked.s, v: derived.v };

  const pick = (next: Hsv) => {
    setPicked(next);
    onChange(hsvToRgb(next));
  };

  const pickHue = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - (rect.left + rect.width / 2);
    const y = rect.top + rect.height / 2 - event.clientY;
    pick({ ...hsv, h: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360 });
  };

  const pickSquare = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pick({ h: hsv.h, s: clamp01((event.clientX - rect.left) / rect.width), v: 1 - clamp01((event.clientY - rect.top) / rect.height) });
  };

  const dragHandlers = (apply: (event: PointerEvent<HTMLDivElement>) => void) => ({
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      apply(event);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) apply(event);
    },
  });

  const handleHueKey = (event: KeyboardEvent) => {
    const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    pick({ ...hsv, h: (hsv.h + direction * (event.shiftKey ? 10 : 1) + 360) % 360 });
  };

  const handleSquareKey = (event: KeyboardEvent) => {
    const delta = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (!delta) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.1 : 0.01;
    pick({ h: hsv.h, s: clamp01(hsv.s + delta[0] * step), v: clamp01(hsv.v + delta[1] * step) });
  };

  const angle = hsv.h * Math.PI / 180;
  return (
    <div className="color-wheel">
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${label} hue`}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        className="color-wheel-hue"
        onKeyDown={handleHueKey}
        {...dragHandlers(pickHue)}
      >
        <div className="color-wheel-ring" />
        <span
          className="color-wheel-handle color-wheel-hue-handle"
          style={{
            left: `${50 + HUE_HANDLE_RADIUS * Math.cos(angle)}%`,
            top: `${50 - HUE_HANDLE_RADIUS * Math.sin(angle)}%`,
          }}
        />
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${label} saturation and brightness`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        className="color-wheel-square"
        style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        onKeyDown={handleSquareKey}
        {...dragHandlers(pickSquare)}
      >
        <span className="color-wheel-handle" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
    </div>
  );
}
