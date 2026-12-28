import { create } from "zustand";
import { useSceneStore } from "./sceneStore";

type WorkspaceTabs = 'scene' | 'character';

interface WorkspaceTabsState {
    //State
    characterPath: string | null;
    activeTab: WorkspaceTabs;

    //Action
    openCharacter: (relativePath: string) => void;
    closeCharacter: ()=>void;
    showTab: (tab: WorkspaceTabs) =>void;
}

export const useWorkspaceTabs = create<WorkspaceTabsState> (
    set =>({
        characterPath: null,
        activeTab: 'scene',
        openCharacter: relativePath=>
            set({characterPath: relativePath, activeTab: 'character'}),
        showTab: tab => set({activeTab: tab}),
        closeCharacter: () => set({
            characterPath: null,
            activeTab: 'scene'
        })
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
