// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectDirectoryHandle } from '../../io/projectFolder';

const readProjectSound = vi.fn<(root: ProjectDirectoryHandle, fileName: string) => Promise<File | null>>();
vi.mock('../../io/projectFolder', () => ({
  readProjectSound: (root: ProjectDirectoryHandle, fileName: string) => readProjectSound(root, fileName),
}));

const { SoundRow } = await import('../inspector/CharacterCustomInspector');

class FakeAudio {
  static instances: FakeAudio[] = [];
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  pause = vi.fn();
  rejectPlay: (error: unknown) => void = () => {};
  play = vi.fn(() => new Promise<void>((_resolve, reject) => { this.rejectPlay = reject; }));
  constructor(public src: string) {
    FakeAudio.instances.push(this);
  }
}

const ROOT = {} as ProjectDirectoryHandle;
const SOUND = new File(['x'], 'growl.ogg');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

function button() {
  return screen.getByRole('button', { name: /Threat sound/ });
}

beforeEach(() => {
  FakeAudio.instances = [];
  readProjectSound.mockReset();
  vi.stubGlobal('Audio', FakeAudio);
  URL.createObjectURL = vi.fn(() => 'blob:sound');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SoundRow', () => {
  it('plays the sound and returns to Play when it ends', async () => {
    readProjectSound.mockResolvedValue(SOUND);
    render(<SoundRow label="Threat" fileName="growl.ogg" rootHandle={ROOT} />);
    await act(async () => { fireEvent.click(button()); });
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].play).toHaveBeenCalledTimes(1);
    expect(button()).toHaveProperty('title', 'Stop');
    act(() => FakeAudio.instances[0].onended?.());
    expect(button()).toHaveProperty('title', 'Play');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:sound');
  });

  it('a second click while the file loads cancels instead of starting a second sound', async () => {
    const load = deferred<File | null>();
    readProjectSound.mockReturnValue(load.promise);
    render(<SoundRow label="Threat" fileName="growl.ogg" rootHandle={ROOT} />);
    act(() => { fireEvent.click(button()); });
    expect(button()).toHaveProperty('title', 'Stop');
    act(() => { fireEvent.click(button()); });
    expect(button()).toHaveProperty('title', 'Play');
    await act(async () => { load.resolve(SOUND); await load.promise; });
    expect(FakeAudio.instances).toHaveLength(0);
    expect(readProjectSound).toHaveBeenCalledTimes(1);
    expect(button()).toHaveProperty('title', 'Play');
  });

  it('does not start playing after the row unmounts during loading', async () => {
    const load = deferred<File | null>();
    readProjectSound.mockReturnValue(load.promise);
    const { unmount } = render(<SoundRow label="Threat" fileName="growl.ogg" rootHandle={ROOT} />);
    act(() => { fireEvent.click(button()); });
    unmount();
    await act(async () => { load.resolve(SOUND); await load.promise; });
    expect(FakeAudio.instances).toHaveLength(0);
  });

  it('does not start the old file after the row switches to another file during loading', async () => {
    const load = deferred<File | null>();
    readProjectSound.mockReturnValue(load.promise);
    const { rerender } = render(<SoundRow label="Threat" fileName="growl.ogg" rootHandle={ROOT} />);
    act(() => { fireEvent.click(button()); });
    rerender(<SoundRow label="Threat" fileName="hiss.ogg" rootHandle={ROOT} />);
    await act(async () => { load.resolve(SOUND); await load.promise; });
    expect(FakeAudio.instances).toHaveLength(0);
    expect(button()).toHaveProperty('title', 'Play');
  });

  it('stopping interrupts play() without reporting an error', async () => {
    readProjectSound.mockResolvedValue(SOUND);
    render(<SoundRow label="Threat" fileName="growl.ogg" rootHandle={ROOT} />);
    await act(async () => { fireEvent.click(button()); });
    const audio = FakeAudio.instances[0];
    act(() => { fireEvent.click(button()); });
    expect(audio.pause).toHaveBeenCalled();
    await act(async () => { audio.rejectPlay(new DOMException('interrupted', 'AbortError')); });
    act(() => audio.onerror?.());
    expect(screen.queryByText('Cannot play file')).toBeNull();
    expect(button()).toHaveProperty('title', 'Play');
  });

  it('reports a missing file and a failed play', async () => {
    readProjectSound.mockResolvedValueOnce(null);
    render(<SoundRow label="Threat" fileName="growl.ogg" rootHandle={ROOT} />);
    await act(async () => { fireEvent.click(button()); });
    expect(screen.getByText('Not found in soundfx')).toBeTruthy();
    expect(button()).toHaveProperty('title', 'Play');

    readProjectSound.mockResolvedValueOnce(SOUND);
    await act(async () => { fireEvent.click(button()); });
    await act(async () => { FakeAudio.instances[0].rejectPlay(new Error('decode')); });
    expect(screen.getByText('Cannot play file')).toBeTruthy();
    expect(button()).toHaveProperty('title', 'Play');
  });

  it('reports a missing project folder without loading', () => {
    render(<SoundRow label="Threat" fileName="growl.ogg" rootHandle={null} />);
    act(() => { fireEvent.click(button()); });
    expect(screen.getByText('No project folder open')).toBeTruthy();
    expect(readProjectSound).not.toHaveBeenCalled();
  });

  it('clears the error when the file changes', async () => {
    readProjectSound.mockResolvedValue(null);
    const { rerender } = render(<SoundRow label="Threat" fileName="missing.ogg" rootHandle={ROOT} />);
    await act(async () => { fireEvent.click(button()); });
    expect(screen.getByText('Not found in soundfx')).toBeTruthy();
    rerender(<SoundRow label="Threat" fileName="growl.ogg" rootHandle={ROOT} />);
    expect(screen.queryByText('Not found in soundfx')).toBeNull();
  });
});
