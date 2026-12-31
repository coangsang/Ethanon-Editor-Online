import { create } from "zustand";
import { useSceneStore } from "./sceneStore";
import { hasUnsavedCharacterEdits } from "../utils/character";

type WorkspaceTabs = 'scene' | 'character';

interface WorkspaceTabsState {
    //State
    characterPath: string | null;
    activeTab: WorkspaceTabs;
    /** Set while the user is asked about unsaved edits; `next` is the character to open instead, or null for none. */
    closeRequest: { next: string | null } | null;

    //Action
    /** Opens a character in place of the open one, which asks first when it has unsaved edits. */
    openCharacter: (relativePath: string) => void;
    /** Closes the tab, but asks first when the character has unsaved edits. */
    requestCloseCharacter: () => void;
    cancelClose: () => void;
    /** Carries out the pending request, once the edits are saved or discarded. */
    finishClose: () => void;
    /** Closes the tab without asking. */
    closeCharacter: ()=>void;
    showTab: (tab: WorkspaceTabs) =>void;
}

const hasUnsavedEdits = (path: string | null) =>
    useSceneStore.getState().projectCharacters.some(c => c.relativePath === path && hasUnsavedCharacterEdits(c));

/** State with this character open in front, or only the scene for null. */
const showing = (characterPath: string | null) =>
    ({ characterPath, activeTab: characterPath === null ? 'scene' : 'character', closeRequest: null }) as const;

export const useWorkspaceTabs = create<WorkspaceTabsState> (
    (set, get) =>({
        characterPath: null,
        activeTab: 'scene',
        closeRequest: null,
        openCharacter: relativePath=>
            set(hasUnsavedEdits(get().characterPath) && relativePath !== get().characterPath
                ? {closeRequest: {next: relativePath}}
                : showing(relativePath)),
        requestCloseCharacter: () =>
            set(hasUnsavedEdits(get().characterPath) ? {closeRequest: {next: null}} : showing(null)),
        cancelClose: () => set({closeRequest: null}),
        finishClose: () => set(s => s.closeRequest ? showing(s.closeRequest.next) : {}),
        showTab: tab => set({activeTab: tab}),
        closeCharacter: () => set(showing(null))
}))

// The open file can be gone after a refresh or after opening another project; the scene is shown then.
const isShown = (tabs: WorkspaceTabsState, characters: { relativePath: string }[]) =>
    tabs.activeTab === 'character' && characters.some(c => c.relativePath === tabs.characterPath);

/** Path of the character whose tab is in front, or null while the scene is. */
export function getShownCharacterPath(): string | null {
    const tabs = useWorkspaceTabs.getState();
    return isShown(tabs, useSceneStore.getState().projectCharacters) ? tabs.characterPath : null;
}

/** Hook version of `getShownCharacterPath`. */
export function useShownCharacterPath(): string | null {
    const tabs = useWorkspaceTabs();
    const shown = useSceneStore(s => isShown(tabs, s.projectCharacters));
    return shown ? tabs.characterPath : null;
}

/** Undoes or redoes in the tab that is in front: the open character or the scene. */
export function stepShownHistory(direction: 'undo' | 'redo') {
    const store = useSceneStore.getState();
    const characterPath = getShownCharacterPath();
    if (characterPath === null) store[direction]();
    else if (direction === 'undo') store.undoCharacter(characterPath);
    else store.redoCharacter(characterPath);
}
