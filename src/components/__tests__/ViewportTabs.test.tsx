// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { useSceneStore } from '../../store/sceneStore';
import { useWorkspaceTabs } from '../../store/workspaceTabs';
import type { ProjectCharacterEntry } from '../../types';

const mounts = vi.hoisted(() => ({ count: 0 }));

vi.mock('../../canvas/Viewport', async () => {
  const { useEffect } = await import('react');
  return {
    Viewport: () => {
      useEffect(() => { mounts.count++; }, []);
      return <div data-testid="scene-viewport" />;
    },
  };
});

const character = (relativePath: string) =>
  ({ name: relativePath.split('/').pop()!, relativePath }) as ProjectCharacterEntry;

const sceneIsHidden = () => screen.getByTestId('scene-viewport').parentElement!.classList.contains('invisible');

describe('viewport tabs', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    localStorage.clear();
    mounts.count = 0;
    useWorkspaceTabs.getState().closeCharacter();
    useSceneStore.setState({
      projectName: 'TestProject',
      projectCharacters: [character('bosses/king.character'), character('hero.character')],
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Characters/ }));
  });

  afterEach(() => {
    cleanup();
    useWorkspaceTabs.getState().closeCharacter();
    useSceneStore.setState({ projectName: null, projectCharacters: [] });
    vi.unstubAllGlobals();
  });

  it('shows no tab bar until a character is opened', () => {
    expect(screen.queryByRole('button', { name: /^Close king/ })).toBeNull();
    expect(sceneIsHidden()).toBe(false);
  });

  it('opens a character, switches back and closes it without remounting the scene viewport', () => {
    fireEvent.click(screen.getByTitle('npcs/bosses/king.character'));
    const tab = screen.getByRole('button', { name: 'king', pressed: true });
    expect(sceneIsHidden()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Scene', pressed: false }));
    expect(sceneIsHidden()).toBe(false);
    expect(tab.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(tab);
    expect(sceneIsHidden()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Close king' }));
    expect(sceneIsHidden()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Close king' })).toBeNull();
    expect(mounts.count).toBe(1);
  });

  it('replaces the open character when another one is clicked', () => {
    fireEvent.click(screen.getByTitle('npcs/bosses/king.character'));
    fireEvent.click(screen.getByTitle('npcs/hero.character'));

    expect(screen.getByRole('button', { name: 'Close hero' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close king' })).toBeNull();
  });

  it('returns to the scene when the open file is no longer in the project', () => {
    fireEvent.click(screen.getByTitle('npcs/hero.character'));
    fireEvent.click(screen.getByRole('button', { name: 'hero', pressed: true }));
    expect(sceneIsHidden()).toBe(true);

    cleanup();
    useSceneStore.setState({ projectCharacters: [] });
    render(<App />);

    expect(sceneIsHidden()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Close hero' })).toBeNull();
  });
});
