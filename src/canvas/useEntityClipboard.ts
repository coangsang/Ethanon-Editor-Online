import { useEffect, type RefObject } from 'react';
import { useSceneStore } from '../store/sceneStore';
import { screenToWorld } from './viewportMath';

// Surfaces that own their clipboard events: text fields, and dialogs covering the scene.
const CLIPBOARD_OWNER_SELECTOR =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [aria-modal="true"]';

function isOwnedElsewhere(event: ClipboardEvent): boolean {
  return event.defaultPrevented || [event.target, document.activeElement].some(
    node => node instanceof Element && node.closest(CLIPBOARD_OWNER_SELECTOR) !== null,
  );
}

function hasTextSelection(): boolean {
  const selection = window.getSelection();
  return selection !== null && !selection.isCollapsed && selection.toString().length > 0;
}

/**
 * Copies and pastes scene entities as XML text through the system clipboard.
 * Pastes land at the pointer, or at the center of the visible viewport when the pointer is elsewhere.
 */
export function useEntityClipboard(containerRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    // Kept in client pixels: the camera can change without the pointer moving.
    let pointer: { x: number; y: number } | null = null;

    const onMouseMove = (event: MouseEvent) => {
      // Checking the target, not the rect, excludes popovers and dialogs drawn over the canvas.
      const isOverViewport = event.target instanceof Node && containerRef.current?.contains(event.target);
      pointer = isOverViewport ? { x: event.clientX, y: event.clientY } : null;
    };
    const onMouseLeave = () => { pointer = null; };

    const getPasteTarget = (container: HTMLElement) => {
      const rect = container.getBoundingClientRect();
      return screenToWorld(
        pointer ? pointer.x - rect.left : rect.width / 2,
        pointer ? pointer.y - rect.top : rect.height / 2,
        useSceneStore.getState().camera,
      );
    };

    const onCopy = (event: ClipboardEvent) => {
      if (!event.clipboardData || isOwnedElsewhere(event) || hasTextSelection()) return;
      const xml = useSceneStore.getState().copySelectedAsXml();
      if (xml === null) return;
      event.clipboardData.setData('text/plain', xml);
      event.preventDefault();
    };

    const onPaste = (event: ClipboardEvent) => {
      const container = containerRef.current;
      if (!container || !event.clipboardData || isOwnedElsewhere(event)) return;
      const text = event.clipboardData.getData('text/plain');
      if (useSceneStore.getState().pasteEntitiesFromXml(text, getPasteTarget(container))) {
        event.preventDefault();
      }
    };

    document.addEventListener('mousemove', onMouseMove);
    document.documentElement.addEventListener('mouseleave', onMouseLeave);
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  }, [containerRef]);
}
