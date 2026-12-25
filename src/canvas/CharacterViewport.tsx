/** Viewport of the open character. Placeholder until it gets its own canvas. */
export function CharacterViewport({ characterPath }: { characterPath: string }) {
  return (
    <div className="character-viewport flex h-full w-full flex-col items-center justify-center gap-1 px-4 text-center">
      <span className="text-xs">Character preview is not available yet</span>
      <span className="max-w-full truncate font-mono text-[11px]">{`npcs/${characterPath}`}</span>
    </div>
  );
}
