// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useViewportEyedropper } from '../../store/viewportEyedropper';
import { ColorControl } from '../ColorControl';
import type { EditorColor } from '../ColorControl';

afterEach(() => cleanup());

it('applies a picked color to the current alpha, not the alpha at the start of the pick', async () => {
  const changes: EditorColor[] = [];
  function Host() {
    const [color, setColor] = useState<EditorColor>({ r: 0, g: 1, b: 0, a: 1 });
    return <ColorControl label="Test" color={color} onChange={next => { changes.push(next); setColor(next); }} />;
  }
  render(<Host />);
  fireEvent.click(screen.getByRole('button', { name: 'Test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick Test from viewport' }));
  fireEvent.change(screen.getByLabelText('Test opacity'), { target: { value: '0.3' } });
  await act(async () => useViewportEyedropper.getState().finish('#336699'));
  expect(changes.at(-1)).toEqual({ r: 0.2, g: 0.4, b: 0.6, a: 0.3 });
});

it('keeps the previous color while dragging when the owner stores 8-bit colors', async () => {
  const quantize = (value: number) => Number((Math.round(value * 255) / 255).toFixed(4));
  function Host() {
    const [color, setColor] = useState<EditorColor>({ r: 0, g: 1, b: 0, a: 1 });
    return <ColorControl label="Test" color={color} onChange={next => setColor({ r: quantize(next.r), g: quantize(next.g), b: quantize(next.b), a: 1 })} />;
  }
  render(<Host />);
  fireEvent.click(screen.getByRole('button', { name: 'Test' }));
  const square = screen.getByRole('slider', { name: 'Test saturation and brightness' });
  for (let i = 0; i < 3; i++) {
    fireEvent.keyDown(square, { key: 'ArrowLeft' });
    await act(() => new Promise(resolve => setTimeout(resolve, 60)));
  }
  expect(screen.getByRole('button', { name: 'Restore previous Test' }).style.backgroundColor).toBe('rgb(0, 255, 0)');
});
