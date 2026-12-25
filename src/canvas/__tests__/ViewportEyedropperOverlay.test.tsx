// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useViewportEyedropper } from '../../store/viewportEyedropper';
import { ViewportEyedropperOverlay } from '../ViewportEyedropperOverlay';
import type { ViewportRefs } from '../viewportTypes';

const getImageData = vi.fn((x: number, y: number) => ({ data: [x, y, 255, 255] }));
const appRender = vi.fn();

function refsWith(app: unknown) {
  return { appRef: { current: app } } as unknown as ViewportRefs;
}
const APP = { render: appRender, canvas: { width: 200, height: 100 } };

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(), clearRect: vi.fn(), strokeRect: vi.fn(), getImageData,
  } as unknown as CanvasRenderingContext2D);
  // Shown at half of its pixel size.
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 100, 50));
});

afterEach(() => {
  act(() => useViewportEyedropper.getState().finish(null));
  cleanup();
  vi.restoreAllMocks();
  appRender.mockClear();
});

function startPick() {
  let result!: Promise<string | null>;
  act(() => { result = useViewportEyedropper.getState().pick(); });
  return result;
}

describe('ViewportEyedropperOverlay', () => {
  it('appears only while picking and samples the pixel under the pointer', async () => {
    render(<ViewportEyedropperOverlay refs={refsWith(APP)} />);
    expect(screen.queryByTestId('viewport-eyedropper')).toBeNull();
    const result = startPick();
    const overlay = screen.getByTestId('viewport-eyedropper');
    expect(appRender).toHaveBeenCalled();

    fireEvent.pointerMove(overlay, { clientX: 30, clientY: 30 });
    expect(screen.getByText('2814FF')).toBeTruthy();
    fireEvent.click(overlay, { clientX: 30, clientY: 30 });
    await expect(result).resolves.toBe('#2814ff');
    expect(screen.queryByTestId('viewport-eyedropper')).toBeNull();
  });

  it('cancels with Escape without passing the key on', async () => {
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    render(<ViewportEyedropperOverlay refs={refsWith(APP)} />);
    const result = startPick();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await expect(result).resolves.toBeNull();
    expect(onWindowKey).not.toHaveBeenCalled();
    window.removeEventListener('keydown', onWindowKey);
  });

  it('cancels with a right click, a newer pick, or a viewport that is not ready', async () => {
    const view = render(<ViewportEyedropperOverlay refs={refsWith(APP)} />);
    const first = startPick();
    const second = startPick();
    await expect(first).resolves.toBeNull();
    fireEvent.contextMenu(screen.getByTestId('viewport-eyedropper'));
    await expect(second).resolves.toBeNull();

    view.rerender(<ViewportEyedropperOverlay refs={refsWith(null)} />);
    await expect(startPick()).resolves.toBeNull();
  });
});
