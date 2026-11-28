// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePersistedViewMode } from '../usePersistedViewMode';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('usePersistedViewMode', () => {
  it('defaults to grid, ignores unknown values, and remembers changes under its key', () => {
    localStorage.setItem('test_view_mode', 'tiles');
    const { result } = renderHook(() => usePersistedViewMode('test_view_mode'));
    expect(result.current[0]).toBe('grid');

    act(() => result.current[1]('list'));

    expect(result.current[0]).toBe('list');
    expect(localStorage.getItem('test_view_mode')).toBe('list');
    expect(renderHook(() => usePersistedViewMode('test_view_mode')).result.current[0]).toBe('list');
  });

  it('still switches modes when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { result } = renderHook(() => usePersistedViewMode('test_view_mode'));
    expect(result.current[0]).toBe('grid');

    act(() => result.current[1]('list'));

    expect(result.current[0]).toBe('list');
  });
});
