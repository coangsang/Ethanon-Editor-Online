import { create } from "zustand";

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