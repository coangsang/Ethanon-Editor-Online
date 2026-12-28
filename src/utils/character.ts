import type {
  CharacterObject,
  EntityInstance,
  EntityTemplate,
  ProjectCharacterEntry,
  ProjectItemEntry,
} from "../types";
import { resolveExternalTemplate } from "./entityTemplate";

/**
 * Character data read from the project's `.character` and `.enml` files for a
 * scene entity whose customData `fileName` points to a `.character` file.
 * Pure data only: viewport drawing lives in `canvas/entityCustomRender.ts`.
 */

/** Entity names (exact match) drawn from a `.character` file via customData `fileName`. */
export const CHARACTER_RENDER_ENTITY_NAMES: readonly string[] = [
  "character_spawn",
  "character_air_attack",
  "copycat_spawn",
  "spider_egg",
  "dungeon44_ethereal_captain_spawn",
  "character_spawn.ent",
  "papa_trainer_spawn",
  "spawn_random_minion",
  "spawn_during_power_up",
  "character_spawn_bat.ent",
  "patroller_spawn",
  "character_air_attack_",
  "dungeon41_1_kingptain_spawn",
  "dungeon42_post_stomper_character_spawn",
  "dungeon42_dude_spawn",
  "dungeon43_moonkeeper_spawn",
  "dungeon43_1_dude_spawn",
  "slot_spawn_patrolling_1",
  "slot_spawn_patrolling_0",
  "dungeon44_prologue_scavenger_b_spawn",
  "spawn_dude_dungeon13",
  "dungeon34_end_air_attack",
  "minion_spawn_1",
  "minion_spawn_0",
  "dungeon38_kingptain_spawn",
  "dungeon38_moonkeeper_spawn",
  "character_spawn_bat",
  "swamp_monster_spawn",
  "utree_mushroom_spitter_spawn.ent",
  "spawn_random_minion.ent",
  "utree_mush_vacuum_spawn.ent",
  "spider_egg.ent",
  "swamp_monster_spawn.ent",
  "fire_elemental_spawn",
  "demon_head_spawn",
  "dungeon39_vampire_spawn",
  "blood_elemental_spawn",
  "tutorial_minion_spawn",
  "dungeon39_jumper_spawn",
  "dungeon40_1_papa_hendrix_spawn",
  "dungeon44_wisdom_shadow_moonkeeper_spawn_pos",
  "dungeon44_wisdom_shadow_dude_spawn_pos",
  "dungeon44_force_shadow_moonkeeper_spawn_pos",
  "dungeon44_force_shadow_dude_spawn_pos",
  "dungeon44_force_shadow_papa_spawn_pos",
  "credits_kingptain_spawn",
  "dungeon24_manage_papa",
  "dungeon24_spawn_dude",
  "dungeon27_ape_spawn",
  "wizard_spawn",
  "dungeon28_ape_spawn",
  "dungeon29_wizard_spawn",
  "dungeon29_spawn_female",
  "dungeon33_moonkeeper",
  "dungeon34_air_attack",
  "dungeon34_ape_spawn",
  "dungeon34_moonkeeper",
  "dungeon39_kingptain_spawn",
  "dungeon39_wizard_spawn",
  "dungeon41_papa_hendrix_spawn",
  "dungeon42_finish_kingptain_spawn",
  "dungeon42_papa_hendrix_spawn",
  "dungeon42_kingptain_spawn_pos",
  "dungeon43_dude_spider_spawn",
  "dungeon43_papa_hendrix_spawn",
  "spawn_dude_a",
  "hoc_salesman_spawn",
  "hoc_challenge_balcony_bat.ent",
  "offer_room_character_spawn",
  "miniboss_spawn",
];

/** `CHARACTER_RENDER_ENTITY_NAMES` as a set, for membership checks. */
export const CHARACTER_RENDER_ENTITY_NAME_SET: ReadonlySet<string> = new Set(
  CHARACTER_RENDER_ENTITY_NAMES,
);

/**
 * Trimmed customData `fileName` of the entity, or null unless it names a
 * `.character` file. Spawners may be missing it or hold a placeholder like `none`.
 */
export function getCharacterFileName(entity: EntityInstance): string | null {
  const variable = entity.customData?.find((v) => v.name === "fileName");
  if (!variable || typeof variable.value !== "string") return null;
  const value = variable.value.trim();
  return value.toLowerCase().endsWith(".character") ? value : null;
}

function normalizeCharacterPath(path: string): string {
  return path
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .toLowerCase();
}

/** Index of each normalized `relativePath` to its first entry; cached per characters array. */
const characterIndexCache = new WeakMap<
  readonly ProjectCharacterEntry[],
  Map<string, number>
>();

function characterIndex(
  characters: readonly ProjectCharacterEntry[],
): Map<string, number> {
  let index = characterIndexCache.get(characters);
  if (!index) {
    index = new Map();
    characters.forEach((c, i) => {
      const rel = normalizeCharacterPath(c.relativePath);
      if (!index!.has(rel)) index!.set(rel, i);
    });
    characterIndexCache.set(characters, index);
  }
  return index;
}

export function findCharacterEntry(
  fileName: string,
  characters: readonly ProjectCharacterEntry[],
): ProjectCharacterEntry | null {
  const wanted = normalizeCharacterPath(fileName);
  // Character entries are relative to the project's npcs folder, while the
  // scene's fileName is relative to the project root ("npcs/...").
  const wantedInNpcs = wanted.replace(/^npcs\//, "");
  const index = characterIndex(characters);
  // The first entry matching either path, as in array order.
  const found = [index.get(wanted), index.get(wantedInNpcs)].filter(
    (i): i is number => i !== undefined,
  );
  return found.length > 0 ? characters[Math.min(...found)] : null;
}

function getCharacterObject(
  fileName: string,
  characters: readonly ProjectCharacterEntry[],
) {
  return (
    findCharacterEntry(fileName, characters)?.objects?.find(
      (o) => o.name === "character",
    ) ?? null
  );
}

/** Raw properties of the `character` block, or null when the file or block is missing. */
export function getCharacterProperties(
  fileName: string,
  characters: readonly ProjectCharacterEntry[],
): CharacterObject["properties"] | null {
  return getCharacterObject(fileName, characters)?.properties ?? null;
}

/** Copy of `characters` with the blocks of `fileName` replaced by `edit`; the same array when the file is unknown. */
function editCharacterObjects(
  characters: ProjectCharacterEntry[],
  fileName: string,
  edit: (objects: CharacterObject[]) => CharacterObject[],
): ProjectCharacterEntry[] {
  const entry = findCharacterEntry(fileName, characters);
  if (!entry?.objects) return characters;
  const objects = edit(entry.objects);
  if (objects === entry.objects) return characters;
  return characters.map((character) =>
    character === entry ? { ...entry, objects } : character,
  );
}

/** Whether the character has edits that are not in its file. */
export function hasUnsavedCharacterEdits(entry: ProjectCharacterEntry): boolean {
  const { objects, savedObjects } = entry;
  return savedObjects !== undefined && objects !== savedObjects && JSON.stringify(objects) !== JSON.stringify(savedObjects);
}

/** Merges `patch` into the `character` block; an undefined value removes the property. */
export function patchCharacterProperties(
  characters: ProjectCharacterEntry[],
  fileName: string,
  patch: Record<string, string | number | boolean | undefined>,
): ProjectCharacterEntry[] {
  return editCharacterObjects(characters, fileName, (objects) => {
    const block = objects.find((object) => object.name === "character");
    if (!block) return objects;
    const properties = Object.fromEntries(
      Object.entries({ ...block.properties, ...patch }).filter(
        (entry): entry is [string, string | number | boolean] =>
          entry[1] !== undefined,
      ),
    );
    return objects.map((object) =>
      object === block ? { ...block, properties } : object,
    );
  });
}

/**
 * Puts a reference to the `.enml` item named `itemName` in an `equippedItem` slot,
 * or empties the slot for null. The slot's own properties are dropped, because they
 * would override those of the referenced item.
 */
export function setCharacterEquippedItem(
  characters: ProjectCharacterEntry[],
  fileName: string,
  slot: string,
  itemName: string | null,
): ProjectCharacterEntry[] {
  return editCharacterObjects(characters, fileName, (objects) => {
    if (itemName === null)
      return objects.filter((object) => object.name !== slot);
    const block = {
      name: slot,
      properties: { reference: itemName, stackSize: 1 },
    };
    return objects.some((object) => object.name === slot)
      ? objects.map((object) => (object.name === slot ? block : object))
      : [...objects, block];
  });
}

/** `reference` of each filled `equippedItem0`..`equippedItem2` slot (null when it defines its own item). */
export function getCharacterSlots(
  fileName: string,
  characters: readonly ProjectCharacterEntry[],
): { slot: string; filled: boolean; reference: string | null }[] {
  const objects = findCharacterEntry(fileName, characters)?.objects;
  return EQUIPPED_ITEM_SLOTS.map((slot) => {
    const block = objects?.find((object) => object.name === slot);
    return {
      slot,
      filled: block !== undefined,
      reference: nonEmptyString(block?.properties.reference),
    };
  });
}

/**
 * `character.properties.name` from the .character file when it exists,
 * otherwise the file's base name without extension (e.g. "blood-priest").
 */
function characterDisplayName(
  fileName: string,
  characters: readonly ProjectCharacterEntry[],
): string {
  const name = getCharacterObject(fileName, characters)?.properties.name;
  if (typeof name === "string" && name.trim().length > 0) return name.trim();
  const base = fileName.trim().replace(/\\/g, "/").split("/").pop() ?? fileName;
  return base.replace(/\.character$/i, "");
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Trimmed `bodySprite` of a `.character` file's `character` block, as the viewport draws it. */
export function getCharacterBodySprite(
  objects: readonly CharacterObject[] | undefined,
): string | null {
  return nonEmptyString(
    objects?.find((o) => o.name === "character")?.properties.bodySprite,
  );
}

/**
 * The `sprite` of the `.enml` item block named `itemName`. `npc-head.enml` is
 * searched first, then the other item files in path order.
 */
export function findItemSprite(
  itemName: string,
  items: readonly ProjectItemEntry[],
): string | null {
  return nonEmptyString(findItemProperties(itemName, items)?.sprite);
}

const itemSearchOrderCache = new WeakMap<
  readonly ProjectItemEntry[],
  readonly ProjectItemEntry[]
>();

/** `npc-head.enml` first, then the other item files in their given order; cached per items array. */
function itemSearchOrder(
  items: readonly ProjectItemEntry[],
): readonly ProjectItemEntry[] {
  let ordered = itemSearchOrderCache.get(items);
  if (!ordered) {
    const isHeadFile = (entry: ProjectItemEntry) =>
      entry.name.toLowerCase() === "npc-head.enml";
    ordered = [
      ...items.filter(isHeadFile),
      ...items.filter((entry) => !isHeadFile(entry)),
    ];
    itemSearchOrderCache.set(items, ordered);
  }
  return ordered;
}

/** Properties of the first item block matching `predicate`, in `itemSearchOrder`. */
function findItemObjectProperties(
  items: readonly ProjectItemEntry[],
  predicate: (object: { name: string; properties: Record<string, unknown> }) => boolean,
): Record<string, unknown> | null {
  for (const entry of itemSearchOrder(items)) {
    const object = entry.objects?.find(predicate);
    if (object) return object.properties;
  }
  return null;
}

/** The `.enml` item block named `itemName` (block name, not `name` property). */
function findItemProperties(
  itemName: string,
  items: readonly ProjectItemEntry[],
): Record<string, unknown> | null {
  return findItemObjectProperties(items, (o) => o.name === itemName);
}

const EQUIPPED_ITEM_SLOTS = [
  "equippedItem0",
  "equippedItem1",
  "equippedItem2",
];

const EQUIPPED_ITEM_TYPE_LABELS: Record<string, string> = {
  armor: "Armor",
  artifact: "Artifact",
  weapon: "Weapon",
};

export type CharacterEquippedItem = {
  /** Block name in the `.character` file, e.g. `equippedItem0`. */
  slot: string;
  /** Display label of `type`: Armor, Artifact, or Weapon. */
  typeLabel: string;
  /** Item `name`, or null when missing. */
  name: string | null;
  /** Item `sprite`, or null when missing or `none`. */
  sprite: string | null;
  /** Item `headlessAlternativeSprite`, present only when set and not `none`. */
  headlessAlternativeSprite?: string;
  /** Weapons only: how the weapon is held relative to the body's pivot. */
  equip?: CharacterWeaponEquip;
};

export type CharacterWeaponEquip = {
  /** `equippedAngle` in degrees (default 0). */
  angle: number;
  /** `equipOffsetX` / `equipOffsetY` in pixels from the body's pivot (default -40, 0). */
  offsetX: number;
  offsetY: number;
};

export const DEFAULT_WEAPON_EQUIP: Readonly<CharacterWeaponEquip> = {
  angle: 0,
  offsetX: -40,
  offsetY: 0,
};

function isFalse(value: unknown): boolean {
  return (
    value === false ||
    (typeof value === "string" && value.trim().toLowerCase() === "false")
  );
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function nonNegativeNumber(value: unknown): number | null {
  const parsed = finiteNumber(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
}

/** Weapon hold transform; each property missing or not a number uses its default. */
function getWeaponEquip(
  properties: Record<string, unknown>,
): CharacterWeaponEquip {
  return {
    angle: finiteNumber(properties.equippedAngle) ?? DEFAULT_WEAPON_EQUIP.angle,
    offsetX:
      finiteNumber(properties.equipOffsetX) ?? DEFAULT_WEAPON_EQUIP.offsetX,
    offsetY:
      finiteNumber(properties.equipOffsetY) ?? DEFAULT_WEAPON_EQUIP.offsetY,
  };
}

/**
 * The `.enml` item block whose `name` property is `itemName` (the target of an
 * `equippedItem` block's `reference`). `npc-head.enml` is searched first.
 */
function findItemByName(
  itemName: string,
  items: readonly ProjectItemEntry[],
): Record<string, unknown> | null {
  return findItemObjectProperties(
    items,
    (o) => nonEmptyString(o.properties.name) === itemName,
  );
}

/**
 * An `equippedItem` block's effective properties: with a `reference`, the
 * referenced `.enml` item's properties, overridden by any set in the block itself.
 */
function resolveEquippedProperties(
  properties: Record<string, unknown>,
  items: readonly ProjectItemEntry[],
): Record<string, unknown> {
  const reference = nonEmptyString(properties.reference);
  const referenced = reference ? findItemByName(reference, items) : null;
  if (!referenced) return properties;
  const merged = { ...referenced, ...properties };
  delete merged.reference;
  delete merged.stackSize;
  return merged;
}

/** What a character field can hold: a head part or an equipped item type. */
export type CharacterItemKind =
  | "hair"
  | "eyes"
  | "armor"
  | "artifact"
  | "weapon";

export type CharacterItemOption = {
  /** Value the character file stores: the block name for head parts, `name` for equipment. */
  key: string;
  /** `.enml` file that defines the item. */
  file: string;
  sprite: string;
};

function isItemOfKind(
  properties: Record<string, unknown>,
  kind: CharacterItemKind,
): boolean {
  const type = nonEmptyString(properties.type)?.toLowerCase();
  const secondaryType = nonEmptyString(
    properties.secondaryType,
  )?.toLowerCase();
  if (kind === "eyes") return type === "head" && secondaryType === "eye";
  // The game's characters also use class heads (`classSkin`) as `hairSprite`.
  if (kind === "hair")
    return (
      type === "head" &&
      (secondaryType === "hair" || secondaryType === "classskin")
    );
  return type === kind;
}

/** Items with a sprite that fit `kind`, in item search order. */
export function getCharacterItemOptions(
  kind: CharacterItemKind,
  items: readonly ProjectItemEntry[],
): CharacterItemOption[] {
  const isHeadPart = kind === "hair" || kind === "eyes";
  const seen = new Set<string>();
  const options: CharacterItemOption[] = [];
  for (const entry of itemSearchOrder(items)) {
    for (const { name, properties } of entry.objects ?? []) {
      const key = isHeadPart ? name : nonEmptyString(properties.name);
      // Only the first item with a key can be referenced; a later one would show another item.
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const sprite = nonEmptyString(properties.sprite);
      if (!sprite || sprite.toLowerCase() === "none") continue;
      if (isItemOfKind(properties, kind))
        options.push({ key, file: entry.name, sprite });
    }
  }
  return options;
}

/** `equippedItem0`..`equippedItem2` blocks with an armor, artifact, or weapon `type`, in slot order. */
export function getCharacterEquippedItems(
  objects:
    | readonly { name: string; properties: Record<string, unknown> }[]
    | null
    | undefined,
  items: readonly ProjectItemEntry[] = [],
): CharacterEquippedItem[] {
  const result: CharacterEquippedItem[] = [];
  for (const slot of EQUIPPED_ITEM_SLOTS) {
    const block = objects?.find((o) => o.name === slot)?.properties;
    const properties = block
      ? resolveEquippedProperties(block, items)
      : undefined;
    const type = nonEmptyString(properties?.type)?.toLowerCase();
    const typeLabel = type ? EQUIPPED_ITEM_TYPE_LABELS[type] : undefined;
    if (!properties || !typeLabel) continue;
    const sprite = nonEmptyString(properties.sprite);
    const headless = nonEmptyString(properties.headlessAlternativeSprite);
    result.push({
      slot,
      typeLabel,
      name: nonEmptyString(properties.name),
      sprite: sprite && sprite.toLowerCase() !== "none" ? sprite : null,
      ...(headless && headless.toLowerCase() !== "none"
        ? { headlessAlternativeSprite: headless }
        : {}),
      ...(type === "weapon" ? { equip: getWeaponEquip(properties) } : {}),
    });
  }
  return result;
}

/** uint color (e.g. 4284590503): the low 24 bits are RGB, the alpha byte is ignored. White means no tint. */
function parseCharacterColor(value: unknown): number | null {
  const parsed = finiteNumber(value);
  if (parsed === null) return null;
  // 0 is the unset value (not black); white multiplies to nothing.
  if (parsed === 0) return null;
  // `>>> 0` also maps a signed 32-bit color (e.g. -1) to its uint form.
  const rgb = (Math.trunc(parsed) >>> 0) & 0xffffff;
  return rgb === 0xffffff ? null : rgb;
}

export type CharacterEntityInfo = {
  /** customData `fileName` as written in the scene. */
  fileName: string;
  /** Display name (see `characterDisplayName`). */
  name: string;
  /** Optional integer resistance from the character block; 20 equals one heart. */
  resistance: number | null;
  /** Optional numeric stats from the character block. */
  level: number | null;
  speed: number | null;
  jumpImpulse: number | null;
  scale: number | null;
  attackMinimumDistance: number | null;
  /** Half-angle in degrees (null when negative); the game's projected angle is twice this value. */
  fieldOfView: number | null;
  /** `character.properties.bodySprite`, or null when missing. */
  bodySprite: string | null;
  /** `character.properties.bodyColor` as 0xRRGGBB (alpha dropped); null when missing or white. */
  bodyColor: number | null;
  /** `character.properties.hairSprite` (an item name), or null when missing. */
  hairName: string | null;
  /** `sprite` of the `.enml` item named by `hairName`, or null when not found. */
  hairSprite: string | null;
  /** `character.properties.eyeSprite` (an item name), or null when missing. */
  eyeName: string | null;
  /** `sprite` of the `.enml` item named by `eyeName`, or null when not found. */
  eyeSprite: string | null;
  /** `character.properties.eyeColor` as 0xRRGGBB (alpha dropped); null when unset or white. */
  eyeColor: number | null;
  /** Blend mode of the eye layer: that of the item's `equipEntity` template; absent when normal or not found. */
  eyeBlendMode?: number;
  /** Armor, artifact, and weapon blocks `equippedItem0`..`equippedItem2`. */
  equippedItems: CharacterEquippedItem[];
  /** Optional sound files (in the project's `soundfx` folder); null when absent. */
  threatDetectedSound: string | null;
  confusedSound: string | null;
  damageSound: string | null;
  /** Whether the `.character` file was found among the project's characters. */
  found: boolean;
  /** `character.properties.keepClassHelm`; false only when explicitly `false`. */
  keepClassHelm: boolean;
};

/** Character data for an entity whose customData `fileName` points to a `.character` file. */
export function getCharacterEntityInfo(
  entity: EntityInstance,
  characters: readonly ProjectCharacterEntry[],
  items: readonly ProjectItemEntry[] = [],
  templates: Record<string, EntityTemplate> = {},
): CharacterEntityInfo | null {
  const fileName = getCharacterFileName(entity);
  if (!fileName) return null;
  const entry = findCharacterEntry(fileName, characters);
  const properties = entry?.objects?.find(
    (o) => o.name === "character",
  )?.properties;
  const hairName = nonEmptyString(properties?.hairSprite);
  const eyeName = nonEmptyString(properties?.eyeSprite);
  const eyeProperties = eyeName ? findItemProperties(eyeName, items) : null;
  const eyeEquipEntity = nonEmptyString(eyeProperties?.equipEntity);
  const eyeBlendMode = eyeEquipEntity
    ? resolveExternalTemplate(eyeEquipEntity, templates)?.blendMode
    : undefined;
  return {
    fileName,
    name: characterDisplayName(fileName, characters),
    resistance:
      typeof properties?.resistance === "number" &&
      Number.isInteger(properties.resistance)
        ? properties.resistance
        : null,
    level: finiteNumber(properties?.level),
    speed: finiteNumber(properties?.speed),
    jumpImpulse: finiteNumber(properties?.jumpImpulse),
    scale: finiteNumber(properties?.scale),
    attackMinimumDistance: nonNegativeNumber(properties?.attackMinimumDistance),
    fieldOfView: nonNegativeNumber(properties?.fieldOfView),
    bodySprite: getCharacterBodySprite(entry?.objects),
    bodyColor: parseCharacterColor(properties?.bodyColor),
    hairName,
    hairSprite: hairName ? findItemSprite(hairName, items) : null,
    eyeName,
    eyeSprite: nonEmptyString(eyeProperties?.sprite),
    eyeColor: parseCharacterColor(properties?.eyeColor),
    ...(eyeBlendMode ? { eyeBlendMode } : {}),
    equippedItems: getCharacterEquippedItems(entry?.objects, items),
    threatDetectedSound: nonEmptyString(properties?.threatDetectedSound),
    confusedSound: nonEmptyString(properties?.confusedSound),
    damageSound: nonEmptyString(properties?.damageSound),
    found: entry !== null,
    keepClassHelm: !isFalse(properties?.keepClassHelm),
  };
}
