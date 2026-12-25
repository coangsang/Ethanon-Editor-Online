import { useMemo, useState } from 'react';
import { getAtlasForTemplate } from '../canvas/viewportMath';
import { useSceneStore } from '../store/sceneStore';
import type { SpriteAtlasFrame } from '../types';
import { getCharacterItemOptions } from '../utils/character';
import type { CharacterItemKind, CharacterItemOption } from '../utils/character';
import { resolveImageUrl } from '../utils/resolveImageUrl';
import { PickerDialog } from './PickerDialog';

const CARD_CLASS = 'flex flex-col items-center gap-1 p-2 rounded border cursor-pointer text-[11px] text-[#eceeef] transition-colors';

/** First frame of a sprite with an atlas, as the viewport draws it; otherwise the whole image. */
function ItemThumbnail({ url, frame }: { url: string; frame?: SpriteAtlasFrame }) {
  if (!frame) return <img src={url} alt="" loading="lazy" decoding="async" className="max-w-full max-h-full object-contain pixelated" />;
  return (
    <svg viewBox={`0 0 ${frame.width} ${frame.height}`} className="w-full h-full" aria-hidden="true">
      {/* The inner svg clips to the frame; the outer one alone would show neighboring frames beside a non-square frame. */}
      <svg width={frame.width} height={frame.height} viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`} overflow="hidden">
        <image href={url} />
      </svg>
    </svg>
  );
}

/** Picks one of the project's `.enml` items that fit `kind`, grouped by the file that defines them. */
export function ItemPickerModal({ kind, title, current, allowNone, onSelect, onClose }: {
  kind: CharacterItemKind;
  title: string;
  current: string | null;
  allowNone: boolean;
  onSelect: (key: string | null) => void;
  onClose: () => void;
}) {
  const items = useSceneStore(s => s.projectItems);
  const imageUrls = useSceneStore(s => s.templateImageUrls);
  const atlases = useSceneStore(s => s.templateAtlases);
  const [search, setSearch] = useState('');
  const options = useMemo(() => getCharacterItemOptions(kind, items), [kind, items]);
  const groups = useMemo(() => {
    const query = search.trim().toLowerCase();
    const byFile = new Map<string, CharacterItemOption[]>();
    for (const option of options) {
      if (query && ![option.key, option.file, option.sprite].some(text => text.toLowerCase().includes(query))) continue;
      const group = byFile.get(option.file);
      if (group) group.push(option);
      else byFile.set(option.file, [option]);
    }
    return [...byFile];
  }, [options, search]);

  const cardClass = (active: boolean) => `${CARD_CLASS} ${active
    ? 'border-[#bec1c5] bg-[#4b4d52] ring-1 ring-[#d2d5db]/50'
    : 'border-[#46484d] bg-[#2b2c2f] hover:bg-[#37393d] hover:border-[#bec1c5]'}`;

  return (
    <PickerDialog title={title} onClose={onClose}>
      <div className="absolute inset-0 flex flex-col">
        <div className="px-4 py-2 flex items-center gap-2 border-b border-gray-700">
          <input
            type="text"
            autoFocus
            aria-label="Search items"
            placeholder="Search name, file, sprite..."
            value={search}
            onChange={event => setSearch(event.target.value)}
            className="flex-1 min-w-0 editor-input text-xs px-2 py-1"
          />
          {allowNone && (
            <button
              type="button"
              aria-pressed={current === null}
              onClick={() => onSelect(null)}
              className="shrink-0 px-3 py-1 rounded border border-gray-700 bg-gray-800 text-xs text-gray-300 cursor-pointer hover:bg-gray-700"
            >
              None
            </button>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-3">
          {groups.length === 0 && (
            <p className="py-8 text-center text-xs text-gray-400">
              {options.length === 0 ? 'The project has no items for this field.' : 'No items match the search.'}
            </p>
          )}
          {groups.map(([file, group]) => (
            <section key={file} aria-label={file}>
              <h3 className="sticky top-0 z-10 py-2 bg-gray-900 text-[11px] font-mono text-gray-400">{file} ({group.length})</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
                {group.map(option => {
                  const url = resolveImageUrl(imageUrls, option.sprite);
                  return (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={option.key === current}
                      title={`${option.key}\n${option.sprite}${url ? '' : ' (image not found)'}`}
                      onClick={() => onSelect(option.key)}
                      className={cardClass(option.key === current)}
                    >
                      <span className="w-16 h-16 p-1 flex items-center justify-center overflow-hidden bg-checkerboard rounded border border-[#46484d] [content-visibility:auto]">
                        {url
                          ? <ItemThumbnail url={url} frame={getAtlasForTemplate({ spriteFile: option.sprite }, atlases)?.frames[0]} />
                          : <span className="text-[9px] text-amber-400">No image</span>}
                      </span>
                      <span className="w-full truncate text-center">{option.key}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </PickerDialog>
  );
}
