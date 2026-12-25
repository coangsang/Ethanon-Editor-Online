// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSceneStore } from '../../store/sceneStore';
import { useViewportEyedropper } from '../../store/viewportEyedropper';
import { SceneProps } from '../SceneProps';

beforeEach(() => {
  const state = useSceneStore.getState();
  useSceneStore.setState({
    scene: {
      ...state.scene,
      properties: {
        ambient: { r: 0.5, g: 0.5, b: 0.5 },
        lightIntensity: 2,
        zAxisDirection: { x: 0, y: -1 },
        parallaxIntensity: 3,
      },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ambientToggle = () => screen.getByRole('button', { name: 'Ambient Light' });
const channelsToggle = () => screen.getByRole('button', { name: 'Ambient Light channels' });
const openAll = () => {
  fireEvent.click(ambientToggle());
  fireEvent.click(channelsToggle());
};

describe('SceneProps Ambient Light color control', () => {
  it('updates ambient RGB from the hex field without exposing alpha', () => {
    render(<SceneProps />);
    fireEvent.click(ambientToggle());

    fireEvent.change(screen.getByLabelText('Ambient Light hex'), {
      target: { value: '#336699' },
    });

    expect(useSceneStore.getState().scene.properties.ambient).toEqual({
      r: 0.2,
      g: 0.4,
      b: 0.6,
    });
    expect(screen.queryByLabelText('Ambient Light alpha')).toBeNull();
    expect(screen.queryByLabelText('Ambient Light opacity')).toBeNull();
    expect(screen.queryByLabelText('Ambient Light A')).toBeNull();
  });

  it('supports presets, float/byte display, channel edits, and reset', () => {
    render(<SceneProps />);
    openAll();

    fireEvent.click(screen.getByLabelText('Ambient Light: Dark'));
    expect(useSceneStore.getState().scene.properties.ambient).toEqual({ r: 0.2, g: 0.2, b: 0.2 });

    fireEvent.change(screen.getByLabelText('Ambient Light value range'), { target: { value: 'byte' } });
    expect((screen.getByLabelText('Ambient Light R') as HTMLInputElement).value).toBe('51');

    fireEvent.change(screen.getByLabelText('Ambient Light R'), { target: { value: '128' } });
    expect(useSceneStore.getState().scene.properties.ambient.r).toBeCloseTo(0.502, 3);

    fireEvent.click(screen.getByRole('button', { name: 'Reset Ambient Light' }));
    expect(useSceneStore.getState().scene.properties.ambient).toEqual({ r: 0.5, g: 0.5, b: 0.5 });
  });

  it('only changes a channel with the wheel when its input owns focus', () => {
    render(<SceneProps />);
    openAll();
    const redInput = screen.getByLabelText('Ambient Light R') as HTMLInputElement;

    fireEvent.wheel(redInput, { deltaY: -1 });
    expect(useSceneStore.getState().scene.properties.ambient.r).toBe(0.5);

    redInput.focus();
    fireEvent.wheel(redInput, { deltaY: -1 });
    expect(useSceneStore.getState().scene.properties.ambient.r).toBe(0.55);
  });

  it('starts as one row with reset available, and closes again when remounted', () => {
    const view = render(<SceneProps />);
    expect(ambientToggle().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Ambient Light hex')).toBeNull();
    expect(screen.getByRole('button', { name: 'Reset Ambient Light' })).toBeTruthy();

    openAll();
    view.unmount();
    render(<SceneProps />);
    expect(ambientToggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('edits channels with the sliders in both display modes', async () => {
    render(<SceneProps />);
    openAll();
    fireEvent.change(screen.getByLabelText('Ambient Light G slider'), { target: { value: '0.25' } });
    await waitFor(() => expect(useSceneStore.getState().scene.properties.ambient).toEqual({ r: 0.5, g: 0.25, b: 0.5 }));

    fireEvent.change(screen.getByLabelText('Ambient Light value range'), { target: { value: 'byte' } });
    fireEvent.change(screen.getByLabelText('Ambient Light G slider'), { target: { value: '51' } });
    await waitFor(() => expect(useSceneStore.getState().scene.properties.ambient.g).toBe(0.2));
  });

  it('starts with the channels collapsed to a summary each time it opens', () => {
    render(<SceneProps />);
    fireEvent.click(ambientToggle());
    expect(channelsToggle().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Ambient Light R')).toBeNull();
    expect(screen.queryByLabelText('Ambient Light value range')).toBeNull();
    expect(screen.getByText('0.5, 0.5, 0.5')).toBeTruthy();

    fireEvent.click(channelsToggle());
    expect(screen.getByLabelText('Ambient Light R')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Ambient Light value range'), { target: { value: 'byte' } });
    fireEvent.click(channelsToggle());
    expect(screen.getByText('128, 128, 128')).toBeTruthy();

    fireEvent.click(channelsToggle());
    fireEvent.click(ambientToggle());
    fireEvent.click(ambientToggle());
    expect(channelsToggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('applies a complete hex value and discards an incomplete one', () => {
    render(<SceneProps />);
    fireEvent.click(ambientToggle());
    const hex = screen.getByLabelText('Ambient Light hex') as HTMLInputElement;
    fireEvent.change(hex, { target: { value: '#3366' } });
    expect(hex.value).toBe('#3366');
    expect(useSceneStore.getState().scene.properties.ambient).toEqual({ r: 0.5, g: 0.5, b: 0.5 });
    fireEvent.blur(hex);
    expect(hex.value).toBe('808080');

    fireEvent.change(hex, { target: { value: '336699' } });
    expect(useSceneStore.getState().scene.properties.ambient).toEqual({ r: 0.2, g: 0.4, b: 0.6 });
    fireEvent.blur(hex);
    expect(hex.value).toBe('336699');
  });

  it('keeps the previous color through a reset', () => {
    useSceneStore.getState().updateSceneProps({ ambient: { r: 0, g: 1, b: 0 } });
    render(<SceneProps />);
    fireEvent.click(ambientToggle());
    fireEvent.click(screen.getByLabelText('Ambient Light: Red'));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Ambient Light' }));
    expect(useSceneStore.getState().scene.properties.ambient).toEqual({ r: 0.5, g: 0.5, b: 0.5 });
    fireEvent.click(screen.getByRole('button', { name: 'Restore previous Ambient Light' }));
    expect(useSceneStore.getState().scene.properties.ambient).toEqual({ r: 0, g: 1, b: 0 });
  });

  it('shows the color before the edits and restores it', () => {
    render(<SceneProps />);
    fireEvent.click(ambientToggle());
    const previous = screen.getByRole('button', { name: 'Restore previous Ambient Light' });
    fireEvent.click(screen.getByLabelText('Ambient Light: Red'));
    fireEvent.click(screen.getByLabelText('Ambient Light: Dark'));
    expect(previous.style.backgroundColor).toBe('rgb(128, 128, 128)');
    fireEvent.click(previous);
    expect(useSceneStore.getState().scene.properties.ambient).toEqual({ r: 0.5, g: 0.5, b: 0.5 });

    // A color changed elsewhere becomes the new previous color.
    act(() => useSceneStore.getState().updateSceneProps({ ambient: { r: 0, g: 1, b: 0 } }));
    expect(previous.style.backgroundColor).toBe('rgb(0, 255, 0)');
  });

  describe('eyedropper', () => {
    const ambient = () => useSceneStore.getState().scene.properties.ambient;
    const pickButton = () => screen.getByRole('button', { name: 'Pick Ambient Light from viewport' });
    const finish = (hex: string | null) => act(async () => useViewportEyedropper.getState().finish(hex));

    it('applies the viewport color, and cancels on a second click', async () => {
      render(<SceneProps />);
      fireEvent.click(ambientToggle());
      fireEvent.click(pickButton());
      expect(pickButton().getAttribute('aria-pressed')).toBe('true');
      await finish('#336699');
      expect(ambient()).toEqual({ r: 0.2, g: 0.4, b: 0.6 });
      expect(pickButton().getAttribute('aria-pressed')).toBe('false');

      fireEvent.click(pickButton());
      await act(async () => { fireEvent.click(pickButton()); });
      expect(useViewportEyedropper.getState().resolve).toBeNull();
      expect(pickButton().getAttribute('aria-pressed')).toBe('false');
      expect(ambient()).toEqual({ r: 0.2, g: 0.4, b: 0.6 });
    });

    it('cancels the pick when the control is collapsed', async () => {
      render(<SceneProps />);
      fireEvent.click(ambientToggle());
      fireEvent.click(pickButton());
      await act(async () => { fireEvent.click(ambientToggle()); });
      expect(useViewportEyedropper.getState().resolve).toBeNull();
    });

    it('cancels the pick when the control unmounts', () => {
      const view = render(<SceneProps />);
      fireEvent.click(ambientToggle());
      fireEvent.click(pickButton());
      expect(useViewportEyedropper.getState().resolve).not.toBeNull();
      view.unmount();
      expect(useViewportEyedropper.getState().resolve).toBeNull();
    });

    it('Alt-click uses the browser eyedropper where it exists', async () => {
      const open = vi.fn().mockRejectedValueOnce(new DOMException('canceled', 'AbortError')).mockResolvedValueOnce({ sRGBHex: '#336699' });
      vi.stubGlobal('EyeDropper', class { open = open; });
      render(<SceneProps />);
      openAll();
      await act(async () => { fireEvent.click(pickButton(), { altKey: true }); });
      expect(ambient()).toEqual({ r: 0.5, g: 0.5, b: 0.5 });
      await act(async () => { fireEvent.click(pickButton(), { altKey: true }); });
      expect(ambient()).toEqual({ r: 0.2, g: 0.4, b: 0.6 });
      expect(useViewportEyedropper.getState().resolve).toBeNull();
    });
  });

  describe('dragging', () => {
    const ambient = () => useSceneStore.getState().scene.properties.ambient;
    const dragGreen = (value: string) =>
      fireEvent.change(screen.getByLabelText('Ambient Light G slider'), { target: { value } });
    const shownGreen = () => (screen.getByLabelText('Ambient Light G') as HTMLInputElement).value;

    it('shows every step at once but stores only the latest color per frame', async () => {
      render(<SceneProps />);
      openAll();
      const writes = vi.fn();
      const unsubscribe = useSceneStore.subscribe(writes);
      for (const value of ['0.1', '0.2', '0.3']) {
        dragGreen(value);
        expect(shownGreen()).toBe(value);
      }
      expect(writes).not.toHaveBeenCalled();
      await waitFor(() => expect(ambient().g).toBe(0.3));
      unsubscribe();
      expect(writes).toHaveBeenCalledTimes(1);
      expect(shownGreen()).toBe('0.3');
    });

    it('keeps the last step when the control unmounts before the frame', () => {
      const view = render(<SceneProps />);
      openAll();
      dragGreen('0.7');
      view.unmount();
      expect(ambient().g).toBe(0.7);
    });

    it('does not let a pending step overwrite a reset', async () => {
      render(<SceneProps />);
      openAll();
      dragGreen('0.7');
      fireEvent.click(screen.getByRole('button', { name: 'Reset Ambient Light' }));
      await act(() => new Promise(resolve => setTimeout(resolve, 60)));
      expect(ambient()).toEqual({ r: 0.5, g: 0.5, b: 0.5 });
      expect(shownGreen()).toBe('0.5');
    });
  });
});
