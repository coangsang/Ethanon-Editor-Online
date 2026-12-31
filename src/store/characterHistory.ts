import type { CharacterObject, ProjectCharacterEntry } from '../types';
import { findCharacterEntry } from '../utils/character';

/** Undo and redo steps of one character. Edits never mutate the blocks, so a step only keeps a reference to them. */
export interface CharacterHistory {
  past: CharacterObject[][];
  future: CharacterObject[][];
  /** The edit that later ones can still join; null starts a new step. */
  lastEdit: { key: string; time: number; press: number } | null;
}

/** Histories by the character's `relativePath`. */
export type CharacterHistories = Record<string, CharacterHistory>;

interface CharacterState {
  projectCharacters: ProjectCharacterEntry[];
  characterHistories: CharacterHistories;
}

const MAX_STEPS = 100;
/** Edits of the same field that follow each other this closely, like typing, are one step. */
const GROUP_MS = 500;

// A drag is one step however long it pauses, and a new press starts a new step.
let press = 0;
let pressed = false;
let releasedAt = 0;
if (typeof window !== 'undefined') {
  const release = () => {
    pressed = false;
    releasedAt = Date.now();
  };
  window.addEventListener('pointerdown', () => {
    press++;
    pressed = true;
  }, true);
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
}

function joinsLastEdit(lastEdit: CharacterHistory['lastEdit'], key: string, time: number): boolean {
  if (lastEdit?.key !== key || lastEdit.press !== press) return false;
  // The last change of a drag can arrive just after the release.
  return pressed || time - Math.max(lastEdit.time, releasedAt) <= GROUP_MS;
}

/** Applies an edit of `fileName` and records it. `key` names what was edited. */
export function editCharacter(
  { projectCharacters, characterHistories }: CharacterState,
  fileName: string,
  key: string,
  edit: (characters: ProjectCharacterEntry[]) => ProjectCharacterEntry[],
): Partial<CharacterState> {
  const before = findCharacterEntry(fileName, projectCharacters);
  const edited = edit(projectCharacters);
  const after = findCharacterEntry(fileName, edited);
  if (!before?.objects || !after || JSON.stringify(before.objects) === JSON.stringify(after.objects)) return {};

  const history = characterHistories[before.relativePath] ?? { past: [], future: [], lastEdit: null };
  const time = Date.now();
  return {
    projectCharacters: edited,
    characterHistories: {
      ...characterHistories,
      [before.relativePath]: {
        past: joinsLastEdit(history.lastEdit, key, time) ? history.past : [...history.past, before.objects].slice(-MAX_STEPS),
        future: [],
        lastEdit: { key, time, press },
      },
    },
  };
}

/** Puts the character back to its saved values and drops its steps. */
export function discardCharacter({ projectCharacters, characterHistories }: CharacterState, relativePath: string): CharacterState {
  return {
    projectCharacters: projectCharacters.map(c => c.relativePath === relativePath ? { ...c, objects: c.savedObjects ?? c.objects } : c),
    characterHistories: Object.fromEntries(Object.entries(characterHistories).filter(([path]) => path !== relativePath)),
  };
}

/** Moves the character one step back or forward. */
export function stepCharacter(
  { projectCharacters, characterHistories }: CharacterState,
  relativePath: string,
  direction: 'undo' | 'redo',
): Partial<CharacterState> {
  const history = characterHistories[relativePath];
  const current = projectCharacters.find(c => c.relativePath === relativePath)?.objects;
  const objects = direction === 'undo' ? history?.past.at(-1) : history?.future[0];
  if (!current || !objects) return {};
  return {
    projectCharacters: projectCharacters.map(c => c.relativePath === relativePath ? { ...c, objects } : c),
    characterHistories: {
      ...characterHistories,
      [relativePath]: direction === 'undo'
        ? { past: history.past.slice(0, -1), future: [current, ...history.future], lastEdit: null }
        : { past: [...history.past, current], future: history.future.slice(1), lastEdit: null },
    },
  };
}
