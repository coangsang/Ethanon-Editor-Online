import { useEffect, useState } from 'react';
import { useSceneStore } from '../store/sceneStore';
import { useWorkspaceTabs } from '../store/workspaceTabs';

const BUTTON = 'inspector-button px-3 py-1 text-xs enabled:cursor-pointer transition-colors';

/**
 * Asks before writing a character file, because every scene that uses the file changes with it.
 * Must be inside an `inspector-ui` element, whose styles give it its colors.
 *
 * `onSaved` replaces what happens after a save: by default the dialog closes and a new file is opened.
 */
export function SaveCharacterDialog({ characterPath, unsaved, onClose, onSaved }: {
  characterPath: string; unsaved: boolean; onClose: () => void; onSaved?: () => void;
}) {
  const saveCharacter = useSceneStore(s => s.saveCharacter);
  const saveCharacterAs = useSceneStore(s => s.saveCharacterAs);
  const openCharacter = useWorkspaceTabs(s => s.openCharacter);
  const folder = `npcs/${characterPath.slice(0, characterPath.lastIndexOf('/') + 1)}`;
  const baseName = characterPath.slice(characterPath.lastIndexOf('/') + 1).replace(/\.character$/i, '');

  /** Null until "Save As New" is chosen. */
  const [filename, setFilename] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const run = async (save: () => Promise<void>) => {
    setSaving(true);
    setError(null);
    try {
      await save();
      (onSaved ?? onClose)();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Save character"
        onSubmit={event => {
          event.preventDefault();
          if (saving || !filename?.trim()) return;
          void run(async () => {
            const created = await saveCharacterAs(characterPath, filename);
            if (!onSaved) openCharacter(created);
          });
        }}
        className="inspector-section w-full max-w-md rounded-lg border p-4 shadow-xl flex flex-col gap-3"
      >
        <h2 className="text-sm font-semibold">{filename === null ? 'Save character' : 'Save as new character'}</h2>
        {filename === null ? (
          <p className="text-xs text-gray-300">
            Saving affects every scene that uses <span className="font-mono break-all">npcs/{characterPath}</span>.
            Comments in the file are removed.
          </p>
        ) : (
          <label className="flex flex-col gap-1 text-xs text-gray-300">
            New file name
            <span className="flex items-center gap-1.5">
              <input
                autoFocus
                value={filename}
                disabled={saving}
                spellCheck={false}
                onFocus={event => event.currentTarget.select()}
                onChange={event => { setFilename(event.target.value); setError(null); }}
                className="flex-1 w-0 editor-input px-2 py-1.5 text-xs"
              />
              <span className="font-mono text-[11px] text-gray-400">.character</span>
            </span>
            <span className="text-[11px] text-gray-400">
              Created in <span className="font-mono break-all">{folder}</span>. The original file is not changed, and scenes keep using it.
            </span>
          </label>
        )}
        {error && <p role="alert" className="text-xs text-red-400 break-words">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" autoFocus disabled={saving} onClick={onClose} className={BUTTON}>Cancel</button>
          {filename === null ? (
            <>
              <button type="button" disabled={saving} onClick={() => { setError(null); setFilename(`${baseName}-copy`); }} className={BUTTON}>
                Save As New
              </button>
              <button
                type="button"
                disabled={saving || !unsaved}
                title={unsaved ? undefined : 'No changes to save'}
                onClick={() => void run(() => saveCharacter(characterPath))}
                className={`${BUTTON} font-semibold`}
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            </>
          ) : (
            <button type="submit" disabled={saving || !filename.trim()} className={`${BUTTON} font-semibold`}>
              {saving ? 'Saving...' : 'Create'}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
