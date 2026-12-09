// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

const STORAGE_KEY = 'ethanon_marquee_select_mode';

describe('marqueeSelectMode persistence', () => {
  afterEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  it('defaults to intersect when localStorage key is unset', async () => {
    localStorage.removeItem(STORAGE_KEY);
    vi.resetModules();
    const { useSceneStore } = await import('../sceneStore');
    expect(useSceneStore.getState().marqueeSelectMode).toBe('intersect');
  });

  it('reads contain from localStorage at module load', async () => {
    localStorage.setItem(STORAGE_KEY, 'contain');
    vi.resetModules();
    const { useSceneStore } = await import('../sceneStore');
    expect(useSceneStore.getState().marqueeSelectMode).toBe('contain');
  });

  it('falls back to intersect when localStorage has bogus value', async () => {
    localStorage.setItem(STORAGE_KEY, 'bogus');
    vi.resetModules();
    const { useSceneStore } = await import('../sceneStore');
    expect(useSceneStore.getState().marqueeSelectMode).toBe('intersect');
  });

  it('stores contain in localStorage when setMarqueeSelectMode is called', async () => {
    localStorage.removeItem(STORAGE_KEY);
    vi.resetModules();
    const { useSceneStore } = await import('../sceneStore');
    useSceneStore.getState().setMarqueeSelectMode('contain');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('contain');
    expect(useSceneStore.getState().marqueeSelectMode).toBe('contain');
  });
});
