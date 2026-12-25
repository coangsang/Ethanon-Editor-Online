import { useEffect, useLayoutEffect, useRef } from 'react';
import type { PointerEvent } from 'react';
import { useViewportEyedropper } from '../store/viewportEyedropper';
import { bytesToHex } from '../utils/hexColor';
import type { ViewportRefs } from './viewportTypes';

/** The magnifier shows this many pixels per side, each enlarged by MAGNIFIER_SCALE. */
const MAGNIFIER_PIXELS = 11;
const MAGNIFIER_SCALE = 8;
const MAGNIFIER_SIZE = MAGNIFIER_PIXELS * MAGNIFIER_SCALE;
const MAGNIFIER_OFFSET = 16;
/** Magnifier plus its hex label and borders, used to keep it inside the viewport. */
const PREVIEW_WIDTH = MAGNIFIER_SIZE + 2;
const PREVIEW_HEIGHT = MAGNIFIER_SIZE + 26;

export function ViewportEyedropperOverlay({ refs }: { refs: ViewportRefs }) {
  const isActive = useViewportEyedropper(s => s.resolve !== null);
  return isActive ? <EyedropperSurface refs={refs} /> : null;
}

/**
 * Covers the viewport with a still of the current frame and samples that still, so moving the
 * pointer never has to read back from the GPU and the picked color is exactly the one shown.
 */
function EyedropperSurface({ refs }: { refs: ViewportRefs }) {
  const finish = useViewportEyedropper(s => s.finish);
  const stillRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const magnifierRef = useRef<HTMLCanvasElement>(null);
  const hexRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const app = refs.appRef.current;
    const still = stillRef.current;
    const context = still?.getContext('2d', { willReadFrequently: true });
    if (!app || !still || !context) {
      finish(null);
      return;
    }
    try {
      // The WebGL buffer is only readable in the same task as the render.
      app.render();
      still.width = app.canvas.width;
      still.height = app.canvas.height;
      context.drawImage(app.canvas, 0, 0);
    } catch (error) {
      console.error('[Viewport] Could not capture the frame for the eyedropper:', error);
      finish(null);
    }
  }, [refs, finish]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish(null);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [finish]);

  const sample = (event: { clientX: number; clientY: number }) => {
    const still = stillRef.current;
    const context = still?.getContext('2d', { willReadFrequently: true });
    if (!still || !context) return null;
    const rect = still.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    const x = Math.max(0, Math.min(still.width - 1, Math.floor(localX / rect.width * still.width)));
    const y = Math.max(0, Math.min(still.height - 1, Math.floor(localY / rect.height * still.height)));
    const [r, g, b] = context.getImageData(x, y, 1, 1).data;
    const hex = bytesToHex(r, g, b);
    return { hex, x, y, localX, localY, rect, still };
  };

  // Written straight to the DOM: this runs on every pointer move.
  const showPreview = (event: PointerEvent) => {
    const preview = previewRef.current;
    const magnifier = magnifierRef.current;
    const context = magnifier?.getContext('2d');
    const point = sample(event);
    if (!preview || !magnifier || !context || !point) return;

    const half = Math.floor(MAGNIFIER_PIXELS / 2);
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, MAGNIFIER_SIZE, MAGNIFIER_SIZE);
    context.drawImage(
      point.still, point.x - half, point.y - half, MAGNIFIER_PIXELS, MAGNIFIER_PIXELS,
      0, 0, MAGNIFIER_SIZE, MAGNIFIER_SIZE,
    );
    // Two outlines keep the center pixel visible on any color.
    const center = half * MAGNIFIER_SCALE;
    context.strokeStyle = '#000';
    context.strokeRect(center - 1.5, center - 1.5, MAGNIFIER_SCALE + 3, MAGNIFIER_SCALE + 3);
    context.strokeStyle = '#fff';
    context.strokeRect(center - 0.5, center - 0.5, MAGNIFIER_SCALE + 1, MAGNIFIER_SCALE + 1);

    const left = point.localX + MAGNIFIER_OFFSET + PREVIEW_WIDTH > point.rect.width
      ? point.localX - MAGNIFIER_OFFSET - PREVIEW_WIDTH : point.localX + MAGNIFIER_OFFSET;
    const top = point.localY + MAGNIFIER_OFFSET + PREVIEW_HEIGHT > point.rect.height
      ? point.localY - MAGNIFIER_OFFSET - PREVIEW_HEIGHT : point.localY + MAGNIFIER_OFFSET;
    preview.style.transform = `translate(${Math.max(0, left)}px, ${Math.max(0, top)}px)`;
    preview.style.visibility = 'visible';
    preview.style.setProperty('--picked-color', point.hex);
    if (hexRef.current) hexRef.current.textContent = point.hex.slice(1).toUpperCase();
  };

  return (
    <div
      data-testid="viewport-eyedropper"
      className="absolute inset-0 z-40 overflow-hidden select-none"
      style={{ cursor: 'crosshair', touchAction: 'none' }}
      onPointerMove={showPreview}
      onPointerLeave={() => { if (previewRef.current) previewRef.current.style.visibility = 'hidden'; }}
      onClick={event => {
        const point = sample(event);
        if (point) finish(point.hex);
      }}
      onContextMenu={event => {
        event.preventDefault();
        finish(null);
      }}
    >
      <canvas ref={stillRef} className="block w-full h-full" />
      <div className="absolute top-2 left-1/2 -translate-x-1/2 pointer-events-none whitespace-nowrap rounded border border-gray-700/80 bg-gray-950/80 px-2 py-1 text-[11px] text-gray-200">
        Click to pick a color, Esc to cancel
      </div>
      <div
        ref={previewRef}
        className="absolute top-0 left-0 pointer-events-none border border-gray-400 bg-gray-950"
        style={{ visibility: 'hidden', width: PREVIEW_WIDTH }}
      >
        <canvas ref={magnifierRef} width={MAGNIFIER_SIZE} height={MAGNIFIER_SIZE} className="block" />
        <div className="flex h-6 items-center gap-1.5 px-1 font-mono text-[11px] text-gray-200">
          <span className="w-4 h-4 shrink-0 border border-gray-400" style={{ backgroundColor: 'var(--picked-color)' }} />
          <span ref={hexRef} />
        </div>
      </div>
    </div>
  );
}
