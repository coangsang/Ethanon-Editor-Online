import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight, Eye, EyeOff, Heart, Play, Square, Tag } from 'lucide-react';
import type { EntityInstance } from '../../types';
import { readProjectSound } from '../../io/projectFolder';
import type { ProjectDirectoryHandle } from '../../io/projectFolder';
import { useSceneStore } from '../../store/sceneStore';
import type { CharacterRenderField } from '../../utils/entityCustomRenderSettings';
import { intToHex } from '../../utils/hexColor';

/** Reserve the same eye column for fields that have no viewport effect. */
function RenderVisibility({ uid, field, label }: { uid: string; field?: CharacterRenderField; label?: string }) {
  const settings = useSceneStore(s => s.customRenderSettings[uid]);
  const setFieldEnabled = useSceneStore(s => s.setCharacterRenderFieldEnabled);
  if (!field) return <span className="w-4 shrink-0" aria-hidden="true" />;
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

/** One sound row: file name plus a Play/Stop button. */
export function SoundRow({ label, fileName, rootHandle }: { label: string; fileName: string; rootHandle: ProjectDirectoryHandle | null }) {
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
    <div className="flex items-center gap-2">
      <span className="w-4 shrink-0" aria-hidden="true" />
      <span className="text-xs text-gray-400 w-20 shrink-0">{label}</span>
      {error ? (
        <span className="flex-1 min-w-0 truncate text-[10px] text-amber-400" title={`${error}: ${fileName}`}>{error}</span>
      ) : (
        <span className="flex-1 min-w-0 truncate text-[10px] text-gray-300 font-mono" title={fileName}>{fileName}</span>
      )}
      <button
        type="button"
        onClick={toggle}
        title={playing ? 'Stop' : 'Play'}
        aria-label={`${playing ? 'Stop' : 'Play'} ${label} sound`}
        className="inspector-button editor-input shrink-0 text-[10px] px-2 py-1 bg-gray-800 cursor-pointer hover:bg-gray-700 transition-colors"
      >
        {playing ? <Square size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
      </button>
    </div>
  );
}
import { ATTACK_MINIMUM_DISTANCE_COLOR, FIELD_OF_VIEW_COLOR } from '../../canvas/entityCustomRender';
import { getCharacterEntityInfo } from '../../utils/character';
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

function FieldLabel({ label, title }: { label: string; title?: string }) {
  return <span className="text-xs text-gray-400 w-20 shrink-0 truncate" title={title ?? label}>{label}</span>;
}

type SwatchProps = { uid: string; field: 'bodyColor' | 'eyeColor'; label: string; target: string; color: number };

const formatColor = (color: number) => intToHex(color).toUpperCase();

/** Color tint of a sprite; clicking it shows or hides the tint in the viewport. */
function ColorSwatch({ uid, field, label, target, color }: SwatchProps) {
  const settings = useSceneStore(s => s.customRenderSettings[uid]);
  const setFieldEnabled = useSceneStore(s => s.setCharacterRenderFieldEnabled);
  const enabled = settings?.fields?.[field] !== false;
  return (
    <button
      type="button"
      aria-label={`Render ${label} in viewport`}
      aria-pressed={enabled}
      disabled={settings?.enabled === false}
      title={`${field} ${formatColor(color)} (multiplied into ${target}). Click to ${enabled ? 'hide' : 'show'} in viewport. Alt+click to apply to all characters.`}
      onClick={event => setFieldEnabled(uid, field, !enabled, event.altKey)}
      className="character-color-swatch"
      style={{ backgroundColor: formatColor(color) }}
    />
  );
}

/** A sprite and its optional color tint on one row. */
function SpriteRow({ uid, field, label, sprite, title, swatch }: {
  uid: string; field: CharacterRenderField; label: string; sprite: string | null; title: string; swatch?: SwatchProps | false;
}) {
  const pingSprite = useSceneStore(s => s.pingSprite);
  return (
    <div className="flex items-center gap-2">
      <RenderVisibility uid={uid} field={field} label={label} />
      <FieldLabel label={label} />
      <button
        type="button"
        disabled={!sprite}
        onClick={() => sprite && pingSprite(sprite)}
        title={title}
        className="inspector-button flex-1 editor-input w-0 font-mono text-[10px] text-left truncate px-2 py-1 bg-gray-800 enabled:cursor-pointer enabled:hover:bg-gray-700 disabled:cursor-not-allowed disabled:text-gray-600 transition-colors"
      >
        {sprite || '(none)'}
      </button>
      {swatch && <ColorSwatch {...swatch} />}
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: number | null }) {
  if (value === null) return null;
  return (
    <div className="flex items-center gap-2">
      <span className="w-4 shrink-0" aria-hidden="true" />
      <FieldLabel label={label} />
      <span className="text-xs text-gray-200" aria-label={`${label}: ${value}`}>{value}</span>
    </div>
  );
}

/** Custom Inspector for entities drawn from a `.character` file (customData `fileName`). */
export function CharacterCustomInspector({ entity }: { entity: EntityInstance }) {
  const characters = useSceneStore(s => s.projectCharacters);
  const items = useSceneStore(s => s.projectItems);
  const templateImageUrls = useSceneStore(s => s.templateImageUrls);
  const rootHandle = useSceneStore(s => s.rootHandle);
  const renderEnabled = useSceneStore(s => s.customRenderSettings[entity.editorEntityUID]?.enabled !== false);
  const setRenderEnabled = useSceneStore(s => s.setCustomRenderEnabled);
  const nameEnabled = useSceneStore(s => s.customRenderSettings[entity.editorEntityUID]?.fields?.name !== false);
  const setFieldEnabled = useSceneStore(s => s.setCharacterRenderFieldEnabled);
  const [openGroups, setOpenGroups] = useState(readOpenGroups);
  const uid = entity.editorEntityUID;
  const info = useMemo(() => getCharacterEntityInfo(entity, characters, items), [entity, characters, items]);
  // Hair is shown only when its sprite image was loaded from the project.
  const hairImageUrl = info?.hairSprite ? resolveImageUrl(templateImageUrls, info.hairSprite) : null;

  const eyeImageUrl = info?.eyeSprite ? resolveImageUrl(templateImageUrls, info.eyeSprite) : null;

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
        <button
          type="button"
          aria-label="Render as Character"
          aria-pressed={renderEnabled}
          title={`Render as Character: ${renderEnabled ? 'on' : 'off'}. Alt+click to apply to all characters.`}
          onClick={event => setRenderEnabled(uid, !renderEnabled, event.altKey)}
          className="inspector-icon-button w-4 h-4 shrink-0 inline-flex items-center justify-center cursor-pointer"
        >
          {renderEnabled ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
        </button>
        <span className="flex-1 min-w-0 truncate text-[13px] text-gray-200 font-semibold" title={info?.found ? info.name : undefined}>
          {info?.found ? info.name : 'Character'}
        </span>
        {info?.found && (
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
        <div className="pl-6 truncate text-[10px] text-gray-400 font-mono" title={info.fileName}>{info.fileName}</div>
      )}
      {!info && <div className="pl-6 text-[11px] italic text-gray-500">No .character fileName in custom data</div>}
      {info && !info.found && <div className="pl-6 text-[11px] text-amber-400">Character file not found in project</div>}
    </div>
  );
  if (!info?.found) return header;

  // Like hair, an item is shown only when its sprite image was loaded from the project.
  const visibleItems = info.equippedItems.filter(item => item.sprite && resolveImageUrl(templateImageUrls, item.sprite));
  const sounds = ([
    ['Threat', info.threatDetectedSound],
    ['Confused', info.confusedSound],
    ['Damage', info.damageSound],
  ] as const).filter((sound): sound is [typeof sound[0], string] => sound[1] !== null);
  const spriteCount = [info.bodySprite, hairImageUrl, eyeImageUrl].filter(Boolean).length + visibleItems.length;
  const eyeSwatch: SwatchProps | false = info.eyeColor !== null
    && { uid, field: 'eyeColor', label: 'Eye Color', target: 'Eyes', color: info.eyeColor };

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
          sprite={info.bodySprite}
          title={info.bodySprite ? `${info.bodySprite} — Ping Sprite in Project Panel` : '(none)'}
          swatch={info.bodyColor !== null && { uid, field: 'bodyColor', label: 'Color', target: 'Body', color: info.bodyColor }}
        />
        {info.hairSprite && hairImageUrl && (
          <SpriteRow uid={uid} field="hair" label="Hair" sprite={info.hairSprite} title={`${info.hairName} — Ping Sprite in Project Panel`} />
        )}
        {info.eyeSprite && eyeImageUrl ? (
          <SpriteRow uid={uid} field="eyes" label="Eyes" sprite={info.eyeSprite} title={`${info.eyeName} — Ping Sprite in Project Panel`} swatch={eyeSwatch} />
        ) : eyeSwatch && (
          <div className="flex items-center gap-2">
            <RenderVisibility uid={uid} />
            <FieldLabel label="Eye Color" />
            <span className="flex-1 min-w-0 truncate text-[10px] text-gray-300 font-mono">{formatColor(eyeSwatch.color)}</span>
            <ColorSwatch {...eyeSwatch} />
          </div>
        )}
        {visibleItems.map(item => (
          <SpriteRow
            key={item.slot}
            uid={uid}
            field={`item:${item.slot}`}
            label={item.typeLabel}
            sprite={item.sprite}
            title={`${item.name ?? item.slot} — Ping Sprite in Project Panel`}
          />
        ))}
        <StatRow label="Scale" value={info.scale} />
      </FieldGroup>
      {(info.resistance !== null || info.level !== null) && (
        <FieldGroup
          title="Stats"
          summary={summarize(info.resistance !== null && `${info.resistance}`, info.level !== null && `Lv ${info.level}`)}
          {...groupProps('stats')}
        >
          {info.resistance !== null && (
            <div className="flex items-center gap-2">
              <RenderVisibility uid={uid} field="resistance" label="Resistance" />
              <FieldLabel label="Resistance" />
              <span className="inline-flex items-center gap-1 text-xs text-gray-200" aria-label={`${info.resistance} resistance, ${info.resistance / 20} hearts`}>
                {info.resistance} · x{info.resistance / 20}
                <Heart size={12} fill="currentColor" aria-hidden="true" />
              </span>
            </div>
          )}
          <StatRow label="Level" value={info.level} />
        </FieldGroup>
      )}
      {(info.speed !== null || info.jumpImpulse !== null) && (
        <FieldGroup
          title="Movement"
          summary={summarize(info.speed !== null && `speed ${info.speed}`, info.jumpImpulse !== null && `jump ${info.jumpImpulse}`)}
          {...groupProps('movement')}
        >
          <StatRow label="Speed" value={info.speed} />
          <StatRow label="Jump Impulse" value={info.jumpImpulse} />
        </FieldGroup>
      )}
      {(info.attackMinimumDistance !== null || info.fieldOfView !== null) && (
        <FieldGroup
          title="Combat"
          summary={summarize(info.attackMinimumDistance !== null && `dist ${info.attackMinimumDistance}`, info.fieldOfView !== null && `${info.fieldOfView}°`)}
          {...groupProps('combat')}
        >
          {info.attackMinimumDistance !== null && (
            <div className="flex items-center gap-2">
              <RenderVisibility uid={uid} field="attackMinimumDistance" label="Attack Minimum Distance" />
              <FieldLabel label="Min Distance" title="Attack Minimum Distance" />
              <span className="inline-flex items-center gap-1 text-xs text-gray-200" aria-label={`Attack Minimum Distance: ${info.attackMinimumDistance}`}>
                {info.attackMinimumDistance}
                <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: `#${ATTACK_MINIMUM_DISTANCE_COLOR.toString(16)}` }} aria-hidden="true" />
              </span>
            </div>
          )}
          {info.fieldOfView !== null && (
            <div className="flex items-center gap-2">
              <RenderVisibility uid={uid} field="fieldOfView" label="Field of View" />
              <FieldLabel label="Field of View" />
              <span
                className="inline-flex items-center gap-1 text-xs text-gray-200"
                aria-label={`Field of View: ${info.fieldOfView} degrees, ${info.fieldOfView * 2} degrees total`}
                title="Projected angle is twice fieldOfView. The guide has an illustrative radius of 80 scene units and scales with camera zoom; it shows the angle, not sight range. Angles of 360° or more are drawn as a full circle."
              >
                {info.fieldOfView}° ({info.fieldOfView * 2}° total)
                <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: `#${FIELD_OF_VIEW_COLOR.toString(16)}` }} aria-hidden="true" />
              </span>
            </div>
          )}
        </FieldGroup>
      )}
      {sounds.length > 0 && (
        <FieldGroup title="Sounds" summary={`${sounds.length} ${sounds.length === 1 ? 'file' : 'files'}`} {...groupProps('sounds')}>
          {sounds.map(([label, fileName]) => <SoundRow key={label} label={label} fileName={fileName} rootHandle={rootHandle} />)}
        </FieldGroup>
      )}
    </>
  );
}
