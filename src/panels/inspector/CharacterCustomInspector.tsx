import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight, Eye, EyeOff, Heart, Pencil, Play, Square, Tag } from 'lucide-react';
import type { EntityInstance } from '../../types';
import { readProjectSound } from '../../io/projectFolder';
import type { ProjectDirectoryHandle } from '../../io/projectFolder';
import { useSceneStore } from '../../store/sceneStore';
import { useWorkspaceTabs } from '../../store/workspaceTabs';
import type { CharacterRenderField } from '../../utils/entityCustomRenderSettings';
import { hexToRgb, intToHex, rgbToHex } from '../../utils/hexColor';
import { ColorControl } from '../../components/ColorControl';
import { ItemPickerModal } from '../../components/ItemPickerModal';
import { SpritePickerModal } from '../../components/SpritePickerModal';
import { AxisNumberInput } from './InspectorControls';

/** Reserve the same eye column for fields that have no viewport effect, or (null `uid`) no scene entity to toggle. */
function RenderVisibility({ uid, field, label }: { uid: string | null; field?: CharacterRenderField; label?: string }) {
  const settings = useSceneStore(s => s.customRenderSettings[uid ?? '']);
  const setFieldEnabled = useSceneStore(s => s.setCharacterRenderFieldEnabled);
  if (!field || uid === null) return <span className="w-4 shrink-0" aria-hidden="true" />;
  const enabled = settings?.fields?.[field] !== false;
  return (
    <button
      type="button"
      aria-label={`Render ${label} in viewport`}
      aria-pressed={enabled}
      disabled={settings?.enabled === false}
      title={`${enabled ? 'Hide' : 'Show'} ${label} in viewport. Alt+click to apply to all characters.`}
      onClick={event => setFieldEnabled(uid, field, !enabled, event.altKey)}
      className="w-4 h-4 shrink-0 inline-flex items-center justify-center rounded-sm text-gray-400 enabled:hover:text-gray-200 enabled:hover:bg-gray-700 enabled:cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-gray-400 disabled:opacity-40 disabled:cursor-not-allowed"
    >
      {enabled ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
    </button>
  );
}

/** One field: viewport toggle (or its empty column), label, and control. */
function FieldRow({ label, title, visibility, children }: {
  label: string; title?: string; visibility?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      {visibility ?? <span className="w-4 shrink-0" aria-hidden="true" />}
      <span className="text-xs text-gray-400 w-20 shrink-0 truncate" title={title ?? label}>{label}</span>
      {children}
    </div>
  );
}

function TextField({ label, value, placeholder, mono = false, onChange }: {
  label: string; value: string; placeholder?: string; mono?: boolean; onChange?: (value: string) => void;
}) {
  return (
    <input
      type="text"
      readOnly={!onChange}
      aria-label={label}
      title={value}
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      onChange={event => onChange?.(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      className={`flex-1 w-0 editor-input px-2 py-1 ${mono ? 'font-mono text-[10px]' : 'text-xs'}`}
    />
  );
}

/** One sound row: file name plus a Play/Stop button. */
export function SoundRow({ label, fileName, rootHandle, onChange }: {
  label: string; fileName: string; rootHandle: ProjectDirectoryHandle | null; onChange?: (fileName: string) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  // Bumped by every play request and every stop, so a pending load can tell it was superseded.
  const requestRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stop = () => {
    requestRef.current++;
    audioRef.current?.pause();
    audioRef.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setPlaying(false);
  };

  // Stop when the row unmounts or points at another file; an error belongs to the previous file.
  useEffect(() => () => {
    stop();
    setError(null);
  }, [fileName, rootHandle]);

  const toggle = async () => {
    if (playing) { stop(); return; }
    setError(null);
    if (!rootHandle) { setError('No project folder open'); return; }
    const request = ++requestRef.current;
    const isCurrent = () => requestRef.current === request;
    // Show Stop while loading, so a second click cancels instead of starting another sound.
    setPlaying(true);
    try {
      const file = await readProjectSound(rootHandle, fileName);
      if (!isCurrent()) return;
      if (!file) { setError('Not found in soundfx'); stop(); return; }
      const url = URL.createObjectURL(file);
      const audio = new Audio(url);
      audio.onended = () => { if (isCurrent()) stop(); };
      audio.onerror = () => { if (isCurrent()) { setError('Cannot play file'); stop(); } };
      audioRef.current = audio;
      urlRef.current = url;
      await audio.play();
    } catch {
      // A play() interrupted by stop() rejects too; that is not an error.
      if (!isCurrent()) return;
      setError('Cannot play file');
      stop();
    }
  };

  return (
    <>
      <FieldRow label={label}>
        <TextField label={`${label} sound file`} value={fileName} mono onChange={onChange} />
        <button
          type="button"
          disabled={!fileName.trim()}
          onClick={toggle}
          title={playing ? 'Stop' : 'Play'}
          aria-label={`${playing ? 'Stop' : 'Play'} ${label} sound`}
          className="inspector-button editor-input shrink-0 text-[10px] px-2 py-1 bg-gray-800 enabled:cursor-pointer enabled:hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {playing ? <Square size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
        </button>
      </FieldRow>
      {error && <div className="pl-6 truncate text-[10px] text-amber-400" title={`${error}: ${fileName}`}>{error}</div>}
    </>
  );
}
import { ATTACK_MINIMUM_DISTANCE_COLOR, FIELD_OF_VIEW_COLOR } from '../../canvas/entityCustomRender';
import { findCharacterEntry, getCharacterEntityInfo, getCharacterProperties, getCharacterSlots, hasUnsavedCharacterEdits } from '../../utils/character';
import type { CharacterItemKind } from '../../utils/character';
import { resolveImageUrl } from '../../utils/resolveImageUrl';

type GroupId = 'appearance' | 'stats' | 'movement' | 'combat' | 'sounds';

const GROUPS_STORAGE_KEY = 'ethanon_character_inspector_groups';
const DEFAULT_OPEN_GROUPS: Record<GroupId, boolean> = {
  appearance: true, stats: true, movement: false, combat: false, sounds: false,
};

function readOpenGroups(): Record<GroupId, boolean> {
  const groups = { ...DEFAULT_OPEN_GROUPS };
  try {
    const saved = JSON.parse(localStorage.getItem(GROUPS_STORAGE_KEY) ?? '{}');
    for (const id of Object.keys(groups) as GroupId[]) {
      if (typeof saved?.[id] === 'boolean') groups[id] = saved[id];
    }
  } catch {
    // Storage can be unavailable or hold invalid data; use the defaults.
  }
  return groups;
}

/** A foldout of related fields. While closed, the header shows a summary of the main values. */
function FieldGroup({ title, summary, open, onToggle, children }: {
  title: string; summary: string; open: boolean; onToggle: () => void; children: ReactNode;
}) {
  return (
    <div className="inspector-section character-group border-b border-gray-700">
      <button type="button" aria-expanded={open} aria-label={title} onClick={onToggle} className="character-group-header">
        <ChevronRight size={14} className={`shrink-0 ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
        <span className="shrink-0 font-semibold">{title}</span>
        {!open && <span className="character-group-summary truncate" title={summary}>{summary}</span>}
      </button>
      {open && <div className="px-3 py-2 flex flex-col gap-1.5">{children}</div>}
    </div>
  );
}

/** Same button as the Sprite field of the default Inspector (it pings the sprite), plus a button that opens a picker. */
function SpriteRow({ uid, field, label, text, sprite, title, renderPicker, pickerDisabled }: {
  uid: string | null;
  /** Without it (nothing to draw) there is no viewport toggle. */
  field?: CharacterRenderField;
  label: string;
  text: string | null;
  sprite: string | null;
  title: string;
  renderPicker?: (close: () => void) => ReactNode;
  /** Reason why the picker cannot open. */
  pickerDisabled?: string;
}) {
  const pingSprite = useSceneStore(s => s.pingSprite);
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <FieldRow label={label} visibility={<RenderVisibility uid={uid} field={field} label={label} />}>
      <button
        type="button"
        disabled={!sprite}
        onClick={() => sprite && pingSprite(sprite)}
        title={title}
        className="inspector-button flex-1 editor-input w-0 font-mono text-[10px] text-left truncate px-2 py-1 bg-gray-800 enabled:cursor-pointer enabled:hover:bg-gray-700 disabled:cursor-not-allowed disabled:text-gray-600 transition-colors"
      >
        {text ?? '(none)'}
      </button>
      {renderPicker && (
        <button
          type="button"
          disabled={pickerDisabled !== undefined}
          onClick={() => setPickerOpen(true)}
          title={pickerDisabled ?? `Change ${label}`}
          aria-label={`Change ${label}`}
          className="inspector-button w-6 h-6 shrink-0 inline-flex items-center justify-center rounded border border-gray-700 bg-gray-800 text-gray-300 enabled:cursor-pointer enabled:hover:bg-gray-700 enabled:hover:text-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Pencil size={12} aria-hidden="true" />
        </button>
      )}
      {pickerOpen && renderPicker?.(() => setPickerOpen(false))}
    </FieldRow>
  );
}

/** A field that names an `.enml` item. */
function ItemRow({ uid, field, kind, label, name, sprite, current, allowNone = true, onChange, pickerDisabled }: {
  uid: string | null; field: CharacterRenderField; kind: CharacterItemKind; label: string;
  name: string | null; sprite: string | null;
  /** Picker key of the current item, or null when it is not one of the project's items. */
  current: string | null;
  allowNone?: boolean;
  onChange?: (key: string | null) => void;
  pickerDisabled?: string;
}) {
  const hasImage = useSceneStore(s => sprite !== null && resolveImageUrl(s.templateImageUrls, sprite) !== null);
  const text = name ?? sprite;
  const status = !sprite ? 'item or sprite not found' : hasImage ? `${sprite} — Ping Sprite in Project Panel` : `${sprite} (image not found)`;
  return (
    <SpriteRow
      uid={uid}
      field={hasImage ? field : undefined}
      label={label}
      text={text}
      sprite={hasImage ? sprite : null}
      title={text ? `${text} — ${status}` : '(none)'}
      pickerDisabled={pickerDisabled}
      renderPicker={onChange && (close => (
        <ItemPickerModal
          kind={kind}
          title={`Select ${label}`}
          current={current}
          allowNone={allowNone}
          onClose={close}
          onSelect={key => {
            onChange(key);
            close();
          }}
        />
      ))}
    />
  );
}

const EQUIPMENT = [['armor', 'Armor'], ['artifact', 'Artifact'], ['weapon', 'Weapon']] as const;

const WHITE = { r: 1, g: 1, b: 1, a: 1 };

/** A tint multiplied into a sprite; null (white) draws the sprite unchanged. */
function ColorRow({ uid, field, label, color, onChange }: {
  uid: string | null; field: 'bodyColor' | 'eyeColor'; label: string; color: number | null;
  /** Without it the color is only shown. */
  onChange?: (color: number) => void;
}) {
  if (!onChange) {
    const hex = color === null ? '#FFFFFF' : intToHex(color).toUpperCase();
    return (
      <FieldRow label={label} visibility={<RenderVisibility uid={uid} field={field} label={label} />}>
        <span className="shrink-0 font-mono text-[10px] text-gray-300">{hex}</span>
        <span className="color-control-bar" title={`${label} ${hex}`} style={{ flex: 1, backgroundColor: hex }} />
      </FieldRow>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <span className="h-6 shrink-0 inline-flex items-center">
        <RenderVisibility uid={uid} field={field} label={label} />
      </span>
      <div className="flex-1 min-w-0">
        <ColorControl
          label={label}
          color={color === null ? WHITE : { ...hexToRgb(intToHex(color)), a: 1 }}
          onChange={next => onChange(Number.parseInt(rgbToHex(next).slice(1), 16))}
          defaultColor={WHITE}
          showAlpha={false}
        />
      </div>
    </div>
  );
}

/** A number of the character block, hidden when the file does not set it. */
function NumberRow({ label, name = label, badge, value, step = 1, min, onChange, visibility, title, children }: {
  label: string;
  /** Full name when `label` is shortened. */
  name?: string;
  badge: string;
  value: number | null;
  step?: number;
  min?: number;
  /** Without it the number is read-only. */
  onChange?: (value: number) => void;
  visibility?: ReactNode;
  title?: string;
  children?: ReactNode;
}) {
  if (value === null) return null;
  return (
    <FieldRow label={label} title={name} visibility={visibility}>
      <div className="flex-1 min-w-0">
        <AxisNumberInput
          axis={badge}
          badgeClass=""
          value={value}
          step={step}
          min={min}
          readOnly={!onChange}
          onChange={onChange && (next => onChange(min === undefined ? next : Math.max(min, next)))}
          ariaLabel={name}
          title={title ?? `${name}: ${value}`}
        />
      </div>
      {children}
    </FieldRow>
  );
}

/** Color of the guide that the viewport draws for a field. */
function GuideColor({ color }: { color: number }) {
  return <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: intToHex(color) }} title="Color of the guide in the viewport" />;
}

/** Resistance can reach 999999999, so large heart counts are shortened (50M). */
const formatHearts = (hearts: number) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(hearts);

/**
 * Custom Inspector for entities drawn from a `.character` file (customData `fileName`).
 *
 * Many scenes share one file, so a scene entity only shows its values and offers to open the
 * character tab. That tab passes its preview entity and `editable`; the viewport toggles belong
 * to scene entities and are left out there.
 */
export function CharacterCustomInspector({ entity, editable = false }: { entity: EntityInstance; editable?: boolean }) {
  const characters = useSceneStore(s => s.projectCharacters);
  const items = useSceneStore(s => s.projectItems);
  const templateImageUrls = useSceneStore(s => s.templateImageUrls);
  const rootHandle = useSceneStore(s => s.rootHandle);
  const renderEnabled = useSceneStore(s => s.customRenderSettings[entity.editorEntityUID]?.enabled !== false);
  const setRenderEnabled = useSceneStore(s => s.setCustomRenderEnabled);
  const nameEnabled = useSceneStore(s => s.customRenderSettings[entity.editorEntityUID]?.fields?.name !== false);
  const setFieldEnabled = useSceneStore(s => s.setCharacterRenderFieldEnabled);
  const updateProperties = useSceneStore(s => s.updateCharacterProperties);
  const equipItem = useSceneStore(s => s.equipCharacterItem);
  const openCharacter = useWorkspaceTabs(s => s.openCharacter);
  const [openGroups, setOpenGroups] = useState(readOpenGroups);
  const uid = editable ? null : entity.editorEntityUID;
  const info = useMemo(() => getCharacterEntityInfo(entity, characters, items), [entity, characters, items]);
  // Text fields edit the raw text, which `info` trims or replaces with a fallback.
  const entry = info && findCharacterEntry(info.fileName, characters);
  const properties = info ? getCharacterProperties(info.fileName, characters) : null;
  const canEdit = editable && properties !== null;
  const rawText = (key: string) => typeof properties?.[key] === 'string' ? properties[key] : null;
  const setProperty = (key: string, value: string | number | undefined) => { if (info) updateProperties(info.fileName, { [key]: value }); };
  /** Handler that changes every entity that uses this file; undefined makes the field read-only. */
  const edit = (key: string) => canEdit ? (value: string | number | undefined) => setProperty(key, value) : undefined;
  const editInteger = (key: string) => canEdit ? (value: number) => setProperty(key, Math.round(value)) : undefined;
  /** Character colors are uint 0xAARRGGBB; opaque alpha also keeps black apart from 0, the unset value. */
  const editColor = (key: string) => canEdit ? (rgb: number) => setProperty(key, (0xff000000 | rgb) >>> 0) : undefined;
  const groupProps = (id: GroupId) => ({
    open: openGroups[id],
    onToggle: () => {
      const next = { ...openGroups, [id]: !openGroups[id] };
      setOpenGroups(next);
      try {
        localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage can be unavailable; the choice still applies until the Inspector remounts.
      }
    },
  });
  const summarize = (...parts: (string | false)[]) => parts.filter(Boolean).join(' · ');

  const header = (
    <div className="inspector-section px-3 py-2 border-b border-gray-700">
      <div className="flex items-center gap-2">
        {uid === null ? <span className="w-4 shrink-0" aria-hidden="true" /> : <button
          type="button"
          aria-label="Render as Character"
          aria-pressed={renderEnabled}
          title={`Render as Character: ${renderEnabled ? 'on' : 'off'}. Alt+click to apply to all characters.`}
          onClick={event => setRenderEnabled(uid, !renderEnabled, event.altKey)}
          className="inspector-icon-button w-4 h-4 shrink-0 inline-flex items-center justify-center cursor-pointer"
        >
          {renderEnabled ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
        </button>}
        {info?.found
          ? <TextField label="Name" value={rawText('name') ?? ''} placeholder={info.name} onChange={edit('name')} />
          : <span className="flex-1 min-w-0 truncate text-[13px] text-gray-200 font-semibold">Character</span>}
        {info?.found && uid !== null && (
          <button
            type="button"
            aria-label="Render Name in viewport"
            aria-pressed={nameEnabled}
            disabled={!renderEnabled}
            title={`${nameEnabled ? 'Hide' : 'Show'} Name in viewport. Alt+click to apply to all characters.`}
            onClick={event => setFieldEnabled(uid, 'name', !nameEnabled, event.altKey)}
            className={`inspector-icon-button ${nameEnabled ? 'active' : ''} w-5 h-5 shrink-0 inline-flex items-center justify-center enabled:cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <Tag size={12} aria-hidden="true" />
          </button>
        )}
      </div>
      {info && (
        <div className="pl-6 mt-1 flex items-center gap-2">
          <span className="flex-1 min-w-0 truncate text-[10px] text-gray-400 font-mono" title={info.fileName}>{info.fileName}</span>
          {!editable && entry && (
            <button
              type="button"
              onClick={() => openCharacter(entry.relativePath)}
              title="Open this character in its own tab to edit it. The file is shared by every entity that uses it."
              className="inspector-button shrink-0 flex items-center gap-1 rounded border border-gray-700 bg-gray-800 px-2 py-0.5 text-[10px] font-semibold text-gray-300 hover:bg-gray-700 hover:text-gray-100 transition-colors"
            >
              <Pencil size={12} aria-hidden="true" /> Edit
            </button>
          )}
        </div>
      )}
      {/* Always takes up its line: appearing on the first edit would move a control that is being dragged. */}
      {canEdit && entry && (
        <div className={`pl-6 text-[10px] ${hasUnsavedCharacterEdits(entry) ? 'text-amber-400' : 'text-gray-500'}`} title="Edits apply to every entity that uses this file. They are lost on project refresh until you save.">
          {hasUnsavedCharacterEdits(entry) ? 'Unsaved changes' : 'No unsaved changes'}
        </div>
      )}
      {!info && <div className="pl-6 text-[11px] italic text-gray-500">No .character fileName in custom data</div>}
      {info && !info.found && <div className="pl-6 text-[11px] text-amber-400">Character file not found in project</div>}
    </div>
  );
  if (!info?.found) return header;

  const slots = getCharacterSlots(info.fileName, characters);
  const freeSlot = slots.find(entry => !entry.filled)?.slot;
  const sounds = ([
    ['Threat', 'threatDetectedSound'],
    ['Confused', 'confusedSound'],
    ['Damage', 'damageSound'],
  ] as const).flatMap(([label, key]) => {
    const fileName = rawText(key);
    return fileName === null ? [] : [{ label, key, fileName }];
  });
  const hasImage = (sprite: string | null) => sprite !== null && resolveImageUrl(templateImageUrls, sprite) !== null;
  const spriteCount = (info.bodySprite ? 1 : 0)
    + [info.hairSprite, info.eyeSprite, ...info.equippedItems.map(item => item.sprite)].filter(hasImage).length;

  return (
    <>
      {header}
      <FieldGroup
        title="Appearance"
        summary={summarize(`${spriteCount} ${spriteCount === 1 ? 'sprite' : 'sprites'}`, info.scale !== null && `x${info.scale}`)}
        {...groupProps('appearance')}
      >
        <SpriteRow
          uid={uid}
          field="body"
          label="Body"
          text={info.bodySprite}
          sprite={info.bodySprite}
          title={info.bodySprite ? `${info.bodySprite} — Ping Sprite in Project Panel` : '(none)'}
          renderPicker={canEdit ? close => (
            <SpritePickerModal
              isOpen
              onClose={close}
              currentSprite={info.bodySprite}
              onSelect={sprite => {
                setProperty('bodySprite', sprite);
                close();
              }}
            />
          ) : undefined}
        />
        {properties?.bodyColor !== undefined && (
          <ColorRow uid={uid} field="bodyColor" label="Body Color" color={info.bodyColor} onChange={editColor('bodyColor')} />
        )}
        {/* Every character of the game sets hairSprite (a bald one uses `faceless`), so it cannot be emptied. */}
        <ItemRow
          uid={uid}
          field="hair"
          kind="hair"
          label="Hair"
          name={info.hairName}
          sprite={info.hairSprite}
          current={info.hairName}
          allowNone={false}
          onChange={canEdit ? key => setProperty('hairSprite', key ?? undefined) : undefined}
        />
        <ItemRow
          uid={uid}
          field="eyes"
          kind="eyes"
          label="Eyes"
          name={info.eyeName}
          sprite={info.eyeSprite}
          current={info.eyeName}
          onChange={canEdit ? key => setProperty('eyeSprite', key ?? undefined) : undefined}
        />
        {properties && (properties.eyeColor !== undefined || info.eyeName) && (
          <ColorRow uid={uid} field="eyeColor" label="Eye Color" color={info.eyeColor} onChange={editColor('eyeColor')} />
        )}
        {EQUIPMENT.flatMap(([kind, label]) => {
          const equipped = info.equippedItems.filter(item => item.typeLabel === label);
          // An empty row takes the first free slot; the game does not tie a slot to an item type.
          const rows = equipped.length > 0 ? equipped : [{ slot: freeSlot, name: null, sprite: null }];
          return rows.map(({ slot, name, sprite }) => (
            <ItemRow
              key={`${kind}:${slot}`}
              uid={uid}
              field={`item:${slot}`}
              kind={kind}
              label={label}
              name={name}
              sprite={sprite}
              current={slots.find(entry => entry.slot === slot)?.reference ?? null}
              onChange={canEdit ? key => { if (slot) equipItem(info.fileName, slot, key); } : undefined}
              pickerDisabled={slot ? undefined : 'All 3 equipment slots are in use'}
            />
          ));
        })}
        <NumberRow label="Scale" badge="×" value={info.scale} step={0.05} min={0} onChange={edit('scale')} />
      </FieldGroup>
      {(info.resistance !== null || info.level !== null) && (
        <FieldGroup
          title="Stats"
          summary={summarize(info.resistance !== null && `${info.resistance}`, info.level !== null && `Lv ${info.level}`)}
          {...groupProps('stats')}
        >
          <NumberRow
            label="Resistance"
            badge="♥"
            value={info.resistance}
            min={0}
            onChange={editInteger('resistance')}
            visibility={<RenderVisibility uid={uid} field="resistance" label="Resistance" />}
          >
            {info.resistance !== null && (
              <span
                className="inline-flex items-center gap-1 shrink-0 text-[11px] text-gray-400"
                title={`${info.resistance / 20} hearts (20 resistance each)`}
                aria-label={`${info.resistance / 20} hearts`}
              >
                x{formatHearts(info.resistance / 20)}
                <Heart size={12} fill="currentColor" aria-hidden="true" />
              </span>
            )}
          </NumberRow>
          <NumberRow label="Level" badge="Lv" value={info.level} min={0} onChange={editInteger('level')} />
        </FieldGroup>
      )}
      {(info.speed !== null || info.jumpImpulse !== null) && (
        <FieldGroup
          title="Movement"
          summary={summarize(info.speed !== null && `speed ${info.speed}`, info.jumpImpulse !== null && `jump ${info.jumpImpulse}`)}
          {...groupProps('movement')}
        >
          <NumberRow label="Speed" badge="→" value={info.speed} step={0.1} onChange={edit('speed')} />
          <NumberRow label="Jump Impulse" badge="↑" value={info.jumpImpulse} step={0.1} onChange={edit('jumpImpulse')} />
        </FieldGroup>
      )}
      {(info.attackMinimumDistance !== null || info.fieldOfView !== null) && (
        <FieldGroup
          title="Combat"
          summary={summarize(info.attackMinimumDistance !== null && `dist ${info.attackMinimumDistance}`, info.fieldOfView !== null && `${info.fieldOfView}°`)}
          {...groupProps('combat')}
        >
          <NumberRow
            label="Min Distance"
            name="Attack Minimum Distance"
            badge="↔"
            value={info.attackMinimumDistance}
            min={0}
            onChange={edit('attackMinimumDistance')}
            visibility={<RenderVisibility uid={uid} field="attackMinimumDistance" label="Attack Minimum Distance" />}
          >
            <GuideColor color={ATTACK_MINIMUM_DISTANCE_COLOR} />
          </NumberRow>
          <NumberRow
            label="Field of View"
            badge="∠"
            value={info.fieldOfView}
            min={0}
            onChange={edit('fieldOfView')}
            visibility={<RenderVisibility uid={uid} field="fieldOfView" label="Field of View" />}
            title="Projected angle is twice fieldOfView. The guide has an illustrative radius of 80 scene units and scales with camera zoom; it shows the angle, not sight range. Angles of 360° or more are drawn as a full circle."
          >
            {info.fieldOfView !== null && (
              <span className="shrink-0 text-[11px] text-gray-400" title="Total projected angle, twice fieldOfView">({info.fieldOfView * 2}°)</span>
            )}
            <GuideColor color={FIELD_OF_VIEW_COLOR} />
          </NumberRow>
        </FieldGroup>
      )}
      {sounds.length > 0 && (
        <FieldGroup title="Sounds" summary={`${sounds.length} ${sounds.length === 1 ? 'file' : 'files'}`} {...groupProps('sounds')}>
          {sounds.map(({ label, key, fileName }) => <SoundRow key={key} label={label} fileName={fileName} rootHandle={rootHandle} onChange={edit(key)} />)}
        </FieldGroup>
      )}
    </>
  );
}
