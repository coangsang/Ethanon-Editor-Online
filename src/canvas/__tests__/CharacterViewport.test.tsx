// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSceneStore } from '../../store/sceneStore';
import type { ProjectCharacterEntry } from '../../types';

vi.mock('../useCharacterRenderer', () => ({ useCharacterRenderer: () => {} }));

import { CharacterViewport } from '../CharacterViewport';

const character = (properties: Record<string, string>) =>
  ({ name: 'a.character', relativePath: 'a.character', objects: [{ name: 'character', properties }] }) as unknown as ProjectCharacterEntry;

describe('CharacterViewport body image message', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    // jsdom has no WebGL, so Pixi fails to start and logs it.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    useSceneStore.setState({ templateImageUrls: { 'body.png': 'body-url' } });
  });

  afterEach(() => {
    cleanup();
    useSceneStore.setState({ projectCharacters: [], templateImageUrls: {} });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    [{ bodySprite: 'gone.png' }, 'Body image not found: gone.png'],
    [{}, 'This character has no body image'],
  ])('explains why nothing is drawn (%o)', (properties, message) => {
    useSceneStore.setState({ projectCharacters: [character(properties as Record<string, string>)] });
    render(<CharacterViewport characterPath="a.character" />);
    expect(screen.getByText(message)).toBeTruthy();
  });

  it('shows no message when the image exists', () => {
    useSceneStore.setState({ projectCharacters: [character({ bodySprite: 'body.png' })] });
    render(<CharacterViewport characterPath="a.character" />);
    expect(screen.queryByText(/body image/i)).toBeNull();
  });
});
