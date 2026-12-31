import type { Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { drawViewportGrid } from '../viewportGrid';
import { computeAdaptiveGridStep } from '../viewportMath';

describe('computeAdaptiveGridStep', () => {
  it('returns baseStep as majorStep when zoom is 1.0', () => {
    const { majorStep, minorStep } = computeAdaptiveGridStep(16, 1.0);
    expect(majorStep).toBe(16);
    expect(minorStep).toBeNull();
  });

  it('scales up majorStep when zoomed out far', () => {
    const { majorStep, minorStep } = computeAdaptiveGridStep(16, 0.25);
    // 16 * 0.25 = 4 (< 14). Next: 32 * 0.25 = 8 (< 14). Next: 64 * 0.25 = 16 (>= 14).
    expect(majorStep).toBe(64);
    // 16 * 0.25 = 4 (< 7), so minorStep is null
    expect(minorStep).toBeNull();
  });

  it('provides minorStep when zoomed in closely', () => {
    const { majorStep, minorStep } = computeAdaptiveGridStep(16, 3.0);
    expect(majorStep).toBe(16);
    // 16 * 3.0 = 48 >= 28, 8 * 3.0 = 24 < 28 -> minorStep = 8
    expect(minorStep).toBe(8);
  });

  it('handles custom gridSize correctly', () => {
    const { majorStep } = computeAdaptiveGridStep(64, 0.1);
    // 64 * 0.1 = 6.4 (< 14). 128 * 0.1 = 12.8 (< 14). 256 * 0.1 = 25.6 (>= 14).
    expect(majorStep).toBe(256);
  });
});

describe('drawViewportGrid', () => {
  it('covers the view with lines one screen pixel wide, and draws an axis only where it is in view', () => {
    const grid = { clear: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() };
    const draw = (x: number, y: number) => {
      vi.clearAllMocks();
      drawViewportGrid(grid as unknown as Graphics, { width: 320, height: 160 }, { x, y, zoom: 2 }, 16);
      return grid.stroke.mock.calls.map(([style]) => style.color);
    };

    // World x from -80 to 80 and y from -40 to 40, plus one cell on each side.
    expect(draw(160, 80)).toEqual([0x25293d, 0x3b4262, 0xe55353, 0x34d399]);
    expect(grid.clear).toHaveBeenCalledOnce();
    expect(grid.moveTo).toHaveBeenCalledWith(-96, -64);
    expect(grid.lineTo).toHaveBeenCalledWith(96, 64);
    expect(grid.stroke.mock.calls.every(([style]) => style.width === 0.5)).toBe(true);

    expect(draw(-2000, 80)).toEqual([0x25293d, 0x3b4262, 0xe55353]);
  });
});
