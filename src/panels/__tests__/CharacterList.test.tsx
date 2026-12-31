// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ProjectCharacterEntry } from '../../types';

const resolveImageUrl = vi.hoisted(() => vi.fn((_urls: unknown, sprite?: string | null) => sprite ? `/${sprite}` : null));
vi.mock('../../utils/resolveImageUrl', () => ({ resolveImageUrl }));

import { useSceneStore } from '../../store/sceneStore';
import { useWorkspaceTabs } from '../../store/workspaceTabs';
import { CharacterList } from '../CharacterList';

const entry = (name: string) => ({
  name: `${name}.character`,
  relativePath: `npcs-dir/${name}.character`,
  objects: [{ name: 'character', properties: { bodySprite: `${name}.png` } }],
}) as ProjectCharacterEntry;

afterEach(() => {
  cleanup();
  useWorkspaceTabs.getState().closeCharacter();
  useSceneStore.setState({ projectName: null, projectCharacters: [], characterHistories: {} });
});

it('draws only the card of the edited character again', () => {
  useSceneStore.setState({ projectName: 'Test', projectCharacters: [entry('a'), entry('b'), entry('c')] });
  render(<CharacterList />);
  fireEvent.click(screen.getByText('a'));
  expect(useWorkspaceTabs.getState().characterPath).toBe('npcs-dir/a.character');

  resolveImageUrl.mockClear();
  act(() => useSceneStore.getState().updateCharacterProperties('npcs/npcs-dir/a.character', { bodySprite: 'new.png' }));
  expect(resolveImageUrl.mock.calls.map(([, sprite]) => sprite)).toEqual(['new.png']);
  expect(screen.getByAltText('a preview').getAttribute('src')).toBe('/new.png');
});
