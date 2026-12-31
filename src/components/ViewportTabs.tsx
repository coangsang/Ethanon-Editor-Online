import { X } from 'lucide-react';
import { useSceneStore } from '../store/sceneStore';
import { hasUnsavedCharacterEdits } from '../utils/character';
import { useWorkspaceTabs } from '../store/workspaceTabs';
import { CloseCharacterDialog } from './CloseCharacterDialog';

/** Tab bar above the viewport. Shown only while a character is open. */
export function ViewportTabs({ characterPath }: { characterPath: string }) {
  const activeTab = useWorkspaceTabs(s => s.activeTab);
  const showTab = useWorkspaceTabs(s => s.showTab);
  const requestClose = useWorkspaceTabs(s => s.requestCloseCharacter);
  const closing = useWorkspaceTabs(s => s.closeRequest !== null);

  const unsaved = useSceneStore(s => s.projectCharacters.some(c => c.relativePath === characterPath && hasUnsavedCharacterEdits(c)));

  const fileName = characterPath.split('/').pop()!;
  const characterName = fileName.replace(/\.character$/i, '') || fileName;

  return (
    <div className="workspace-tabs flex shrink-0 border-b border-gray-700 items-stretch text-xs select-none">
      <button
        type="button"
        aria-pressed={activeTab === 'scene'}
        onClick={() => showTab('scene')}
        className={`workspace-tab px-4 border-r ${activeTab === 'scene' ? 'workspace-tab-active' : ''}`}
      >
        Scene
      </button>
      <div className={`workspace-tab flex min-w-0 items-center border-r ${activeTab === 'character' ? 'workspace-tab-active' : ''}`}>
        <button
          type="button"
          aria-pressed={activeTab === 'character'}
          onClick={() => showTab('character')}
          title={`npcs/${characterPath}${unsaved ? ' (unsaved changes)' : ''}`}
          className="workspace-tab-label h-full min-w-0 max-w-60 truncate pl-4 pr-1"
        >
          {unsaved && <span aria-hidden="true">• </span>}{characterName}
        </button>
        <button
          type="button"
          onClick={requestClose}
          title={`Close ${characterName}`}
          aria-label={`Close ${characterName}`}
          className="workspace-tab-close mr-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded"
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>
      {closing && <CloseCharacterDialog characterPath={characterPath} characterName={characterName} />}
    </div>
  );
}
