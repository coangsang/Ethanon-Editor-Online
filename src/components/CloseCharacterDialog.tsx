import { useEffect, useState } from 'react';
import { useSceneStore } from '../store/sceneStore';
import { useWorkspaceTabs } from '../store/workspaceTabs';
import { SaveCharacterDialog } from './SaveCharacterDialog';

const BUTTON = 'inspector-button px-3 py-1 text-xs cursor-pointer transition-colors';

/** Asks what to do with the unsaved edits of a character whose tab is closing. */
export function CloseCharacterDialog({ characterPath, characterName }: { characterPath: string; characterName: string }) {
  const cancelClose = useWorkspaceTabs(s => s.cancelClose);
  const finishClose = useWorkspaceTabs(s => s.finishClose);
  const discardEdits = useSceneStore(s => s.discardCharacterEdits);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // The save dialog handles Escape itself, and ignores it while it writes the file.
    if (saving) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancelClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelClose, saving]);

  return (
    // The dialogs take their colors from the Inspector's styles.
    <div className="inspector-ui">
      {saving ? (
        <SaveCharacterDialog characterPath={characterPath} unsaved onClose={cancelClose} onSaved={finishClose} />
      ) : (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Close character"
            className="inspector-section w-full max-w-xs rounded-lg border p-4 shadow-xl flex flex-col gap-4"
          >
            <h2 className="text-sm font-semibold break-words">Save changes to {characterName}?</h2>
            <div className="flex justify-end gap-2">
              <button type="button" autoFocus onClick={cancelClose} className={BUTTON}>Cancel</button>
              <button type="button" onClick={() => { discardEdits(characterPath); finishClose(); }} className={BUTTON}>Don&apos;t Save</button>
              <button type="button" onClick={() => setSaving(true)} className={`${BUTTON} font-semibold`}>Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
