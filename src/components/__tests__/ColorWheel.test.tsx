// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hsvToRgb, rgbToHsv } from '../../utils/hsv';
import type { Rgb } from '../../utils/hsv';
import { ColorWheel } from '../ColorWheel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(initial: Rgb) {
  let current = initial;
  function Host() {
    const [color, setColor] = useState(initial);
    return <ColorWheel label="Test" color={color} onChange={next => { current = next; setColor(next); }} />;
  }
  render(<Host />);
  const hue = screen.getByRole('slider', { name: 'Test hue' });
  const square = screen.getByRole('slider', { name: 'Test saturation and brightness' });
  for (const element of [hue, square]) {
    let captured = false;
    element.setPointerCapture = () => { captured = true; };
    element.hasPointerCapture = () => captured;
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
  }
  return { hue, square, color: () => current };
}

describe('hsv conversion', () => {
  it.each([
    [{ h: 0, s: 1, v: 1 }, { r: 1, g: 0, b: 0 }],
    [{ h: 60, s: 1, v: 1 }, { r: 1, g: 1, b: 0 }],
    [{ h: 120, s: 1, v: 1 }, { r: 0, g: 1, b: 0 }],
    [{ h: 240, s: 1, v: 1 }, { r: 0, g: 0, b: 1 }],
    [{ h: 300, s: 0.5, v: 0.8 }, { r: 0.8, g: 0.4, b: 0.8 }],
    [{ h: 0, s: 0, v: 0.5 }, { r: 0.5, g: 0.5, b: 0.5 }],
  ])('converts %o both ways', (hsv, rgb) => {
    expect(hsvToRgb(hsv)).toEqual(rgb);
    const back = rgbToHsv(rgb);
    expect(back.h).toBeCloseTo(hsv.h, 5);
    expect(back.s).toBeCloseTo(hsv.s, 5);
    expect(back.v).toBeCloseTo(hsv.v, 5);
  });
});

describe('ColorWheel', () => {
  it('picks hue counterclockwise from red on the right, and only while dragging', () => {
    const { hue, color } = setup({ r: 1, g: 0, b: 0 });
    fireEvent.pointerMove(hue, { clientX: 0, clientY: 50 });
    expect(color()).toEqual({ r: 1, g: 0, b: 0 });
    fireEvent.pointerDown(hue, { button: 0, clientX: 0, clientY: 50 });
    expect(color()).toEqual({ r: 0, g: 1, b: 1 });
    fireEvent.pointerMove(hue, { clientX: 50, clientY: 0 });
    expect(color()).toEqual({ r: 0.5, g: 1, b: 0 });
  });

  it('keeps the hue while the square passes through gray and black', () => {
    const { hue, square, color } = setup({ r: 0, g: 0, b: 1 });
    fireEvent.pointerDown(square, { button: 0, clientX: 0, clientY: 100 });
    expect(color()).toEqual({ r: 0, g: 0, b: 0 });
    expect(hue.getAttribute('aria-valuenow')).toBe('240');
    fireEvent.pointerMove(square, { clientX: 500, clientY: -20 });
    expect(color()).toEqual({ r: 0, g: 0, b: 1 });
  });

  it('keeps the handle inside the square for channels above 1', () => {
    const { square } = setup({ r: 2, g: 1, b: 1 });
    const handle = square.firstElementChild as HTMLElement;
    expect(handle.style.top).toBe('0%');
    expect(handle.style.left).toBe('0%');
  });

  it('supports arrow keys', () => {
    const { hue, square, color } = setup({ r: 1, g: 0, b: 0 });
    fireEvent.keyDown(square, { key: 'ArrowDown', shiftKey: true });
    expect(color()).toEqual({ r: 0.9, g: 0, b: 0 });
    fireEvent.keyDown(hue, { key: 'ArrowLeft' });
    expect(hue.getAttribute('aria-valuenow')).toBe('359');
  });
});
