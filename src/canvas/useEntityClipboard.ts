import { useEffect, type RefObject } from 'react';
import { useSceneStore } from '../store/sceneStore';
import { getShownCharacterPath } from '../store/workspaceTabs';
import { screenToWorld } from './viewportMath';

// Text fields own their clipboard events.
// A <select> has no text to copy or paste, so a focused one (such as Paste Mode) does not block entity copy/paste.
const CLIPBOARD_OWNER_SELECTOR = 'input, textarea, [contenteditable]:not([contenteditable="false"])';

function isOwnedElsewhere(event: ClipboardEvent): boolean {
  // An open dialog covers the scene: focus inside it may sit on the body, so check for the dialog itself.
  // The character tab hides the scene, so nothing in it may be copied, cut, or pasted unseen.
  return event.defaultPrevented || getShownCharacterPath() !== null || document.querySelector('[aria-modal="true"]') !== null
    || [event.target, document.activeElement].some(
      node => node instanceof Element && node.closest(CLIPBOARD_OWNER_SELECTOR) !== null,
    );
}

// Stable default, so the listeners are not re-attached on every render.
const noGesture = () => false;

function hasTextSelection(): boolean {
  const selection = window.getSelection();
  return selection !== null && !selection.isCollapsed && selection.toString().length > 0;
}

/**
 * Copies, cuts, and pastes scene entities as XML text through the system clipboard.
 * Cut is a copy followed by deleting the selection, as one undo step.
 * Pastes land at the pointer, or at the center of the visible viewport when the pointer is elsewhere.
 * Ctrl/Cmd+Shift+V pastes in place, at the coordinates in the XML.
 * While `isSelectionGestureActive` reports a press, drag, or marquee in progress, cut and paste are
 * ignored, as Delete is: they would act on the selection the gesture is about to replace.
 */
export function useEntityClipboard(
  containerRef: RefObject<HTMLElement | null>,
  isSelectionGestureActive: () => boolean = noGesture,
) {
  useEffect(() => {
    // Kept in client pixels: the camera can change without the pointer moving.
    let pointer: { x: number; y: number } | null = null;
    // A paste event does not report modifiers, so the shortcut that caused it is read from the
    // last keydown. Every keydown rewrites it, so a later Ctrl+V or menu paste is not in place.
    let pasteInPlace = false;

    const onKeyDown = (event: KeyboardEvent) => {
      pasteInPlace = (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey
        && (event.key.toLowerCase() === 'v' || event.code === 'KeyV');
    };
    const onBlur = () => { pasteInPlace = false; };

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

    // Returns whether the selection was written to the clipboard.
    const writeSelection = (event: ClipboardEvent): boolean => {
      if (!event.clipboardData || isOwnedElsewhere(event) || hasTextSelection()) return false;
      const xml = useSceneStore.getState().copySelectedAsXml();
      if (xml === null) return false;
      event.clipboardData.setData('text/plain', xml);
      event.preventDefault();
      return true;
    };

    const onCopy = (event: ClipboardEvent) => {
      writeSelection(event);
    };

    const onCut = (event: ClipboardEvent) => {
      if (isSelectionGestureActive()) return;
      if (writeSelection(event)) useSceneStore.getState().deleteSelected();
    };

    const onPaste = (event: ClipboardEvent) => {
      const inPlace = pasteInPlace;
      pasteInPlace = false;
      const container = containerRef.current;
      if (!container || !event.clipboardData || isOwnedElsewhere(event) || isSelectionGestureActive()) return;
      const text = event.clipboardData.getData('text/plain');
      const store = useSceneStore.getState();
      const pasted = inPlace
        ? store.pasteEntitiesInPlace(text)
        : store.pasteEntitiesFromXml(text, getPasteTarget(container));
      if (pasted) event.preventDefault();
    };

    // Capture phase: a handler that stops the keydown must not leave a stale value behind.
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    document.addEventListener('mousemove', onMouseMove);
    document.documentElement.addEventListener('mouseleave', onMouseLeave);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('mousemove', onMouseMove);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
    };
  }, [containerRef, isSelectionGestureActive]);
}
