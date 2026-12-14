# Changelog

All notable changes to the Magic Rampage scene editor are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

Character (monster) preview in the viewport. No scene or prefab format changes:
every character display setting is editor-only and is not saved to the scene.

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

### Changed

- Copy and paste use the system clipboard: selected entities and their children are
  copied as XML text and can be pasted into another scene, tab, or window. Entity XML
  copied from an `.esc` file can be pasted too. Pasted entities are centered at the
  pointer, or in the visible viewport when the pointer is outside it.
- Inspector sprite cut fields are labelled Col (x) and Row (y).
