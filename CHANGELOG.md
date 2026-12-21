# Changelog

All notable changes to the Magic Rampage scene editor are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.2.0] - 2026-12-21

Character (monster) preview, multi-select in the viewport, and copy and paste through
the system clipboard. No scene or prefab format changes: every character display
setting, the marquee selection mode, and the paste mode are editor-only and are not
saved to the scene.

### Added

- **Project panel**
  - Characters list: scans `.character` files in the project and shows a thumbnail
    from the character's body sprite (with a fallback icon), with search and a
    list/grid view toggle.
  - Scenes and Prefabs lists get search and a list/grid view toggle; the chosen
    view mode is remembered per list.
- **Viewport: character rendering**
  - 70 game spawner entities (such as `character_spawn`, `character_air_attack`,
    `copycat_spawn`, `spider_egg`) whose `fileName` points to a `.character` file
    are drawn as the character instead of the spawner sprite. A spawner with a missing or
    placeholder `fileName` (such as `none`) keeps its normal sprite.
  - The character sprite is a composite of body, armor, hair, artifact, eyes, and
    weapon layers aligned on their pivots, with body color, eye color, and eye blend
    mode. The weapon is drawn under the body using `equipOffsetX/Y` and
    `equippedAngle`; `keepClassHelm = false` hides the hair, otherwise armor uses
    its `headlessAlternativeSprite` when present.
  - Overlays: character name label, resistance, attack distance, and field of view.
- **Hiding character render parts**
  - "Render as Character" checkbox per entity; turning it off draws the plain
    spawner sprite.
  - An eye button on each Character inspector row hides or shows that part in the
    viewport: name, resistance, attack distance, field of view, body, body color,
    hair, eyes, eye color, and each equipped item.
  - Alt+click on the checkbox or an eye button applies the same state to every
    character in the scene at the moment of the click. Characters added afterward
    start with every part shown. For equipment, Alt+click applies to items of the
    same type (Armor, Artifact, Weapon) on every character.
  - These settings reset when another scene is loaded.
- **Inspector**
  - Read-only Character inspector: name, file, resistance, level, speed, jump
    impulse, scale, attack minimum distance, field of view, Body/Hair/Eyes/Armor/
    Artifact/Weapon rows with Ping buttons, and playable sounds (threatDetected,
    confused, damage).
  - Shows the path and a warning when the referenced `.character` file is missing.

- **Viewport: multi-select**
  - Ctrl/Cmd/Shift+click toggles an entity in the selection; Alt+click removes it.
    A plain click on an entity in a multi-selection selects only that entity.
  - Marquee with Ctrl/Cmd/Shift adds to the selection; with Alt it subtracts.
    A modifier-click on empty space keeps the current selection.
  - With the Select, Move, and Rotate tools, pressing on an entity and dragging
    more than 4 px starts a marquee from the press point; a shorter drag counts as a
    click. A plain drag with the Rotate tool still rotates, starting after that
    threshold.
  - Escape or switching away from the window cancels a pending press or marquee.
- **Clipboard**
  - `Ctrl`/`Cmd`+`X` cuts the selection and its children, as one undo step. Pasting
    them back keeps references to them working.
  - `Ctrl`/`Cmd`+`Shift`+`V` pastes at the copied coordinates.
- **Settings**
  - Selection > Marquee Selection: Touch (default) selects every entity the box
    overlaps; Fully inside selects only entities enclosed by the box. Applies to
    replace, add, and subtract marquees and is remembered in the browser.
  - Clipboard > Paste Mode: At pointer (default) adds pasted entities at once;
    Place with cursor shows them as a preview under the cursor; one left click places
    them and ends the preview, and right-click or `Escape` cancels it. Remembered in
    the browser.

### Changed

- Copy and paste use the system clipboard as `<Entity>` XML, so entities paste into
  another scene, tab, or window, and to or from an `.esc` file's `<EntitiesInScene>`.
- Pasted entities are centered at the pointer, or in the viewport when the pointer is
  outside it, instead of 16 px from the original.
- `Escape` cancels placing a template or prefab, as right-click does.
- `Ctrl`/`Cmd`+`A` outside the Hierarchy and text fields does nothing; it used to
  highlight the page text.
- The Settings popover is capped to the window height and scrolls.
- Inspector sprite cut fields are labelled Col (x) and Row (y).

### Fixed

- `Ctrl`/`Cmd`+`Shift`+`Z` redoes, like `Ctrl`/`Cmd`+`Y`; it used to undo.
- Clicking to place a template or prefab no longer also selects or drags the entity
  under the cursor, or starts a marquee.
- Paste no longer adds entities behind an open dialog.
- Releasing the mouse outside the viewport no longer swallows the next click.
- Collision data parsing no longer hangs on an unterminated quoted value that
  contains many backslashes (exponential regex backtracking). Valid values parse
  the same as before.
