import { useEffect, useId, useRef, useState } from 'react';
import { ChevronRight, Pipette, RotateCcw } from 'lucide-react';
import { useViewportEyedropper } from '../store/viewportEyedropper';
import { hexToRgb, isHexColor, rgbToHex } from '../utils/hexColor';
import { isSameRgb } from '../utils/hsv';
import { ColorWheel } from './ColorWheel';
import './ColorControl.css';

export type EditorColor = { r: number; g: number; b: number; a: number };

const PRESETS: Array<{ label: string; color: EditorColor }> = [
  { label: 'White', color: { r: 1, g: 1, b: 1, a: 1 } },
  { label: 'Red', color: { r: 1, g: 0, b: 0, a: 1 } },
  { label: 'Green', color: { r: 0, g: 1, b: 0, a: 1 } },
  { label: 'Blue', color: { r: 0, g: 0.4, b: 1, a: 1 } },
  { label: 'Yellow', color: { r: 1, g: 0.9, b: 0, a: 1 } },
  { label: 'Magenta', color: { r: 1, g: 0.2, b: 0.8, a: 1 } },
  { label: 'Cyan', color: { r: 0, g: 0.9, b: 1, a: 1 } },
  { label: 'Dark', color: { r: 0.2, g: 0.2, b: 0.2, a: 1 } },
];

function toCss({ r, g, b, a }: EditorColor): string {
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}

/** Track of a channel slider: the color at the channel's minimum and maximum. */
function channelGradient(color: EditorColor, channel: keyof EditorColor, direction = 'to right'): string {
  const base = channel === 'a' ? color : { ...color, a: 1 };
  return `linear-gradient(${direction}, ${toCss({ ...base, [channel]: 0 })}, ${toCss({ ...base, [channel]: 1 })})`;
}

const isSameColor = (a: EditorColor, b: EditorColor) => isSameRgb(a, b) && a.a === b.a;

/** Chromium-only screen color picker; missing from the TypeScript DOM types. */
type EyeDropperConstructor = new () => { open: () => Promise<{ sRGBHex: string }> };
const getEyeDropper = () => (window as { EyeDropper?: EyeDropperConstructor }).EyeDropper;

/**
 * Delivers a stream of drag updates at most once per frame, latest value only. Delivery waits until
 * the frame has painted, so a slow consumer does not hold back the control being dragged.
 */
function useFrameDelivery<T>(deliver: (value: T) => void) {
  const deliverRef = useRef(deliver);
  const pendingRef = useRef<{ value: T } | null>(null);
  const frameRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => { deliverRef.current = deliver; });

  const cancel = () => {
    cancelAnimationFrame(frameRef.current);
    clearTimeout(timerRef.current);
    pendingRef.current = null;
  };
  const schedule = (value: T) => {
    const isScheduled = pendingRef.current !== null;
    pendingRef.current = { value };
    if (isScheduled) return;
    frameRef.current = requestAnimationFrame(() => {
      timerRef.current = setTimeout(() => {
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending) deliverRef.current(pending.value);
      });
    });
  };

  // Do not lose the last update when the control unmounts mid-frame.
  useEffect(() => () => {
    cancelAnimationFrame(frameRef.current);
    clearTimeout(timerRef.current);
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) deliverRef.current(pending.value);
  }, []);

  return { schedule, cancel };
}

/** Hex field that applies a complete RRGGBB value and drops an incomplete one on blur. */
function HexInput({ label, value, onCommit }: { label: string; value: string; onCommit: (hex: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="text"
      aria-label={`${label} hex`}
      title="Hex color, RRGGBB"
      value={draft ?? value.replace('#', '').toUpperCase()}
      maxLength={7}
      spellCheck={false}
      onChange={event => {
        const next = event.target.value.trim();
        setDraft(next);
        if (isHexColor(next)) onCommit(next);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={event => { if (event.key === 'Enter') setDraft(null); }}
      className="color-control-input editor-input-mono w-20 shrink-0"
    />
  );
}

/** One-row color field; the row expands in place to the color wheel, channels, hex value, and presets. */
export function ColorControl({
  label,
  color: storedColor,
  onChange,
  defaultColor,
  showAlpha = true,
}: {
  label: string;
  color: EditorColor;
  onChange: (color: EditorColor) => void;
  /** Color applied by the reset button; without it there is no reset. */
  defaultColor?: EditorColor;
  showAlpha?: boolean;
}) {
  const [mode, setMode] = useState<'float' | 'byte'>('float');
  const [open, setOpen] = useState(false);
  const [channelsOpen, setChannelsOpen] = useState(false);
  const panelId = useId();
  // While dragging, the control shows its own draft and the stored color follows once per frame.
  const [draft, setDraft] = useState<EditorColor | null>(null);
  const color = draft ?? storedColor;
  const delivery = useFrameDelivery((next: EditorColor) => {
    onChange(next);
    setDraft(null);
  });
  const hexValue = rgbToHex(color);
  const rgbaCss = toCss(color);
  const channels = showAlpha ? (['r', 'g', 'b', 'a'] as const) : (['r', 'g', 'b'] as const);

  // `original` is the color before the edits made here; a color changed elsewhere (undo, another scene) replaces it.
  const [session, setSession] = useState({ original: color, last: color });
  const original = isSameColor(color, session.last) ? session.original : color;
  const EyeDropper = getEyeDropper();

  /** Apply a single edit right away. */
  const change = (next: EditorColor) => {
    delivery.cancel();
    setSession({ original, last: next });
    setDraft(null);
    onChange(next);
  };

  /** Apply an edit that is part of a drag. */
  const changeLive = (next: EditorColor) => {
    setSession({ original, last: next });
    setDraft(next);
    delivery.schedule(next);
  };

  const applyHex = (hex: string) => change({ ...color, ...hexToRgb(hex) });
  // A pick resolves later, so it must apply to the color of that moment, not of the click that started it.
  const applyHexRef = useRef(applyHex);
  useEffect(() => { applyHexRef.current = applyHex; });

  const [isPicking, setIsPicking] = useState(false);
  const isPickingRef = useRef(false);
  const cancelPick = () => {
    if (isPickingRef.current) useViewportEyedropper.getState().finish(null);
  };
  // A pick must not outlive the control that asked for it.
  useEffect(() => cancelPick, []);

  const pickFromViewport = async () => {
    isPickingRef.current = true;
    setIsPicking(true);
    const hex = await useViewportEyedropper.getState().pick();
    isPickingRef.current = false;
    setIsPicking(false);
    return hex;
  };

  const startPick = async (fromScreen: boolean) => {
    const wasPicking = isPickingRef.current;
    cancelPick();
    let hex: string | null = null;
    if (fromScreen && EyeDropper) {
      // Escape cancels the browser eyedropper by rejecting.
      hex = await new EyeDropper().open().then(result => result.sRGBHex, () => null);
    } else if (!wasPicking) {
      hex = await pickFromViewport();
    }
    if (hex && isHexColor(hex)) applyHexRef.current(hex);
  };

  const toDisplay = (value: number) => mode === 'byte' ? Math.round(value * 255) : value;
  const formatChannel = (value: number) => Number(toDisplay(value).toFixed(2));

  const updateChannel = (channel: keyof EditorColor, value: number, apply = change) => {
    const normalized = mode === 'byte' ? Number((value / 255).toFixed(4)) : value;
    apply({ ...color, [channel]: Math.max(0, Math.min(1, normalized)) });
  };

  const toggleOpen = () => {
    cancelPick();
    setOpen(!open);
    setSession({ original: color, last: color });
    setChannelsOpen(false);
  };

  const channelSummary = channels.map(channel => formatChannel(color[channel])).join(', ');

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={toggleOpen}
          title={`${label} ${hexValue.toUpperCase()}${showAlpha ? `, alpha ${Number(color.a.toFixed(2))}` : ''}`}
          className="color-control-toggle"
        >
          <ChevronRight size={14} className={`shrink-0 ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
          <span className="color-control-title flex-1 min-w-0 truncate text-xs text-gray-300 text-left">{label}</span>
          <span className="color-control-bar bg-checkerboard" aria-hidden="true">
            <span className="block w-full h-full" style={{ backgroundColor: rgbaCss }} />
          </span>
        </button>
        {defaultColor && (
          <button
            type="button"
            onClick={() => change(defaultColor)}
            aria-label={`Reset ${label}`}
            title={`Reset ${label}`}
            className="color-control-button inspector-button shrink-0 inline-flex items-center justify-center w-6 rounded border cursor-pointer"
          >
            <RotateCcw size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (
        <div id={panelId} className="color-control inspector-subsection flex flex-col gap-1.5 rounded border border-gray-800 bg-gray-950/40 p-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={event => { void startPick(event.altKey); }}
              aria-label={`Pick ${label} from viewport`}
              aria-pressed={isPicking}
              title={`Pick a color from the viewport.${EyeDropper ? ' Alt+click to pick from anywhere on the screen.' : ''}`}
              className="color-control-button color-control-pick inspector-button inline-flex items-center justify-center w-6 rounded border cursor-pointer"
            >
              <Pipette size={14} aria-hidden="true" />
            </button>
            <div className="color-control-compare bg-checkerboard">
              <button
                type="button"
                onClick={() => change(original)}
                aria-label={`Restore previous ${label}`}
                title="Previous color. Click to restore."
                style={{ backgroundColor: toCss(original) }}
              />
              <span title="Current color" style={{ backgroundColor: rgbaCss }} />
            </div>
          </div>

          <div className="flex justify-center gap-2">
            <ColorWheel label={label} color={color} onChange={rgb => changeLive({ ...color, ...rgb })} />
            {showAlpha && (
              <div className="color-control-alpha bg-checkerboard">
                <input
                  type="range"
                  aria-label={`${label} opacity`}
                  title={`Alpha ${formatChannel(color.a)}`}
                  min={0}
                  max={1}
                  step={0.01}
                  value={color.a}
                  onChange={event => changeLive({ ...color, a: Number.parseFloat(event.target.value) || 0 })}
                  className="color-control-alpha-slider"
                  style={{ backgroundImage: channelGradient(color, 'a', 'to top') }}
                />
              </div>
            )}
          </div>

          <div className="color-control-channels flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                aria-label={`${label} channels`}
                aria-expanded={channelsOpen}
                onClick={() => setChannelsOpen(!channelsOpen)}
                className="color-control-toggle"
              >
                <ChevronRight size={12} className={`shrink-0 ${channelsOpen ? 'rotate-90' : ''}`} aria-hidden="true" />
                <span className="shrink-0 text-[11px]">{showAlpha ? 'RGBA' : 'RGB'}</span>
                {!channelsOpen && (
                  <span className="flex-1 min-w-0 truncate text-right font-mono text-[10px]" title={channelSummary}>{channelSummary}</span>
                )}
              </button>
              {channelsOpen && (
                <select
                  aria-label={`${label} value range`}
                  title="Show channels as 0..1 or as 8-bit 0..255"
                  value={mode}
                  onChange={event => setMode(event.target.value === 'byte' ? 'byte' : 'float')}
                  className="color-control-input editor-input shrink-0 cursor-pointer"
                >
                  <option value="float">RGB 0-1.0</option>
                  <option value="byte">RGB 0-255</option>
                </select>
              )}
            </div>
            {channelsOpen && channels.map(channel => {
              const displayValue = toDisplay(color[channel]);
              const step = mode === 'byte' ? 1 : 0.05;
              const max = mode === 'byte' ? 255 : 1;
              const name = channel.toUpperCase();

              return (
                <div key={channel} className="flex items-center gap-1.5">
                  <span className="w-2.5 shrink-0 text-[11px] text-gray-400" aria-hidden="true">{name}</span>
                  <div className={`color-control-track ${channel === 'a' ? 'bg-checkerboard' : ''}`}>
                    <input
                      type="range"
                      aria-label={channel === 'a' ? `${label} alpha` : `${label} ${name} slider`}
                      min={0}
                      max={max}
                      step={mode === 'byte' ? 1 : 0.01}
                      value={displayValue}
                      onChange={event => updateChannel(channel, Number.parseFloat(event.target.value) || 0, changeLive)}
                      className="color-control-slider"
                      style={{ backgroundImage: channelGradient(color, channel) }}
                    />
                  </div>
                  <input
                    type="number"
                    aria-label={`${label} ${name}`}
                    value={displayValue}
                    step={step}
                    min={0}
                    max={max}
                    onWheel={event => {
                      if (document.activeElement !== event.currentTarget) return;
                      event.preventDefault();
                      const delta = event.deltaY < 0 ? step : -step;
                      let next = Math.max(0, Math.min(max, displayValue + delta));
                      if (mode === 'float') next = Number(next.toFixed(3));
                      updateChannel(channel, next);
                    }}
                    onChange={event => updateChannel(channel, Number.parseFloat(event.target.value) || 0)}
                    className="color-control-input editor-input-mono w-12 shrink-0"
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] text-gray-400" aria-hidden="true">Hexadecimal</span>
            <HexInput label={label} value={hexValue} onCommit={applyHex} />
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {PRESETS.map(preset => (
              <button
                key={preset.label}
                type="button"
                aria-label={`${label}: ${preset.label}`}
                onClick={() => change({ ...preset.color, a: showAlpha ? preset.color.a : color.a })}
                title={preset.label}
                className="color-control-swatch inspector-swatch w-4 h-4 rounded border border-gray-700 cursor-pointer"
                style={{ backgroundColor: rgbToHex(preset.color) }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
