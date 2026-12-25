import { useMemo, useState } from "react";
import { useSceneStore } from "../store/sceneStore";
import { ViewModeToggle } from "../components/ViewModeToggle";
import { usePersistedViewMode } from "../components/usePersistedViewMode";
import { getCharacterBodySprite } from "../utils/character";
import { resolveImageUrl } from "../utils/resolveImageUrl";
import { useWorkspaceTabs } from "../store/workspaceTabs";

interface CharacterThumbnailProps {
  imageUrl: string | null;
  label: string;
  compact?: boolean;
}

function CharacterThumbnail({
  imageUrl,
  label,
  compact = false,
}: CharacterThumbnailProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = imageUrl !== null && failedUrl === imageUrl;

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded border border-[#46484d] bg-checkerboard ${
        compact ? "h-7 w-7" : "h-8 w-8"
      }`}
    >
      {imageUrl && !imageFailed ? (
        <img
          src={imageUrl}
          alt={`${label} preview`}
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(imageUrl)}
          className="h-full w-full object-contain pointer-events-none"
        />
      ) : (
        <span className="font-mono text-xs font-bold text-[#bec1c5] select-none">
          C
        </span>
      )}
    </div>
  );
}

export function CharacterList() {
  const openCharacter = useWorkspaceTabs(s => s.openCharacter);
  const openPath = useWorkspaceTabs(s => s.characterPath);
  const projectName = useSceneStore((s) => s.projectName);
  const projectCharacters = useSceneStore((s) => s.projectCharacters);
  const templateImageUrls = useSceneStore((s) => s.templateImageUrls);
  const [viewMode, handleSetViewMode] = usePersistedViewMode(
    "ethanon_character_view_mode",
  );
  const [searchQuery, setSearchQuery] = useState("");

  // Display data shared by the grid and list views, computed once per character.
  const rows = useMemo(
    () =>
      projectCharacters.map((character) => {
        const lastSlash = character.relativePath.lastIndexOf("/");
        return {
          character,
          cleanName:
            character.name.replace(/\.character$/i, "") || character.name,
          dirPrefix:
            lastSlash !== -1
              ? character.relativePath.slice(0, lastSlash + 1)
              : "/",
          imageUrl: resolveImageUrl(
            templateImageUrls,
            getCharacterBodySprite(character.objects),
          ),
        };
      }),
    [projectCharacters, templateImageUrls],
  );

  const filteredCharacters = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return rows;

    return rows.filter(({ character, cleanName }) => {
      const matchObject = character.objects?.[0]?.name
        .toLowerCase()
        .includes(query);

      return (
        cleanName.toLowerCase().includes(query) ||
        character.name.toLowerCase().includes(query) ||
        character.relativePath.toLowerCase().includes(query) ||
        Boolean(matchObject)
      );
    });
  }, [rows, searchQuery]);

  if (!projectName) {
    return (
      <div className="project-empty-state flex h-full items-center justify-center px-4 text-center text-xs text-[#a2a5aa]">
        No project open
      </div>
    );
  }

  if (projectCharacters.length === 0) {
    return (
      <div className="project-empty-state flex h-full flex-col items-center justify-center px-4 text-center text-xs text-[#a2a5aa] gap-1.5">
        <span>
          No characters in{" "}
          <code className="text-[#eceeef] font-mono px-1 py-0.5 bg-[#292a2d] rounded border border-[#46484d]">
            /npcs
          </code>
        </span>
      </div>
    );
  }

  return (
    <div className="character-list-ui flex flex-col h-full bg-[#252629] select-none">
      {/* Header bar */}
      <div className="asset-list-header px-3 py-1.5 min-h-[34px] border-b border-[#46484d] bg-[#2c2d30] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            placeholder="Filter characters (.character)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="asset-list-search editor-input bg-[#303135] border-[#46484d] text-[#eceeef] placeholder-[#a2a5aa] focus:border-[#d2d5db] w-44"
          />
        </div>
        <div className="flex items-center gap-2">
          <ViewModeToggle mode={viewMode} onChange={handleSetViewMode} />
        </div>
      </div>

      {/* Content list / grid */}
      <div className="project-resource-list flex-1 overflow-y-auto p-2 pr-1.5 hierarchy-scrollbar">
        {filteredCharacters.length === 0 ? (
          <div className="px-3 py-6 text-xs text-[#a2a5aa] text-center italic">
            No matching characters found
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid gap-2 grid-auto-scenes">
            {filteredCharacters.map(({ character, cleanName, dirPrefix, imageUrl }) => {
              return (
                <button
                  key={character.relativePath}
                  type="button"
                  title={`npcs/${character.relativePath}`}
                  className={`project-resource-card flex min-w-0 items-center gap-2 rounded border border-[#46484d] bg-[#2b2c2f] px-2.5 py-2 text-left text-[#eceeef] select-none transition-colors ${
                    character.relativePath === openPath ? "project-resource-card-active" : ""
                  }`}
                  onClick={()=>openCharacter(character.relativePath)}
                >
                  <CharacterThumbnail imageUrl={imageUrl} label={cleanName} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-[#eceeef]">
                      {cleanName}
                    </span>
                    <span className="block truncate text-[10px] text-[#bec1c5] font-mono">
                      {dirPrefix}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {filteredCharacters.map(({ character, cleanName, dirPrefix, imageUrl }) => {
              return (
                <button
                  key={character.relativePath}
                  type="button"
                  title={`npcs/${character.relativePath}`}
                  className={`project-resource-card flex min-w-0 items-center justify-between gap-2 rounded border border-[#46484d] bg-[#2b2c2f] px-2.5 py-1.5 text-left text-[#eceeef] select-none transition-colors ${
                    character.relativePath === openPath ? "project-resource-card-active" : ""
                  }`}
                  onClick={()=>openCharacter(character.relativePath)}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CharacterThumbnail
                      imageUrl={imageUrl}
                      label={cleanName}
                      compact
                    />
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="text-xs text-[#eceeef] truncate font-medium">
                        {cleanName}
                      </span>
                      <span className="text-[10px] text-[#bec1c5] font-mono px-1 py-0.2 bg-[#292a2d] rounded border border-[#46484d]">
                        .character
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] text-[#bec1c5] font-mono px-1.5 py-0.5 rounded border border-[#46484d] bg-[#292a2d]">
                      {dirPrefix}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
