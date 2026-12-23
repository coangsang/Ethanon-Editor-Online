import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';
import type { EntityInstance } from '../types';
import { syncEntitiesCustomDataRefs } from '../utils/customDataRef';
import { syncLocalPositions } from '../utils/sceneHierarchy';
import { parsePrefabEntities, type RawPrefabEntity } from './parsePrefab';
import { SCENE_XML_BUILDER_OPTIONS, serializeSceneEntityNode } from './serializeScene';

// Loose <Entity> siblings have no single root, so every payload is parsed inside this one.
const WRAPPER_TAG = 'Clipboard';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' });

/**
 * Serializes the entities in `uids` with their world position, parent UID, and local position,
 * as loose `<Entity>` nodes with no root, so the text can be pasted straight into a scene file's
 * `<EntitiesInScene>`.
 */
export function serializeClipboardEntities(
  sceneEntities: EntityInstance[],
  uids: ReadonlySet<string>,
): string | null {
  // Sync against the whole scene so refs to entities outside the copied set carry current values.
  const copied = syncEntitiesCustomDataRefs(sceneEntities).filter(e => uids.has(e.editorEntityUID));
  if (copied.length === 0) return null;

  const builder = new XMLBuilder(SCENE_XML_BUILDER_OPTIONS as any);
  return builder.build({ Entity: copied.map(e => serializeSceneEntityNode(e)) });
}

function isNode(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function findRawEntities(wrapper: unknown): unknown[] {
  if (!isNode(wrapper)) return [];
  const keys = Object.keys(wrapper);
  if (keys.length !== 1) return [];

  let raw: unknown;
  if (keys[0] === 'Entity') {
    raw = wrapper.Entity;
  } else if (keys[0] === 'EntitiesInScene' && isNode(wrapper.EntitiesInScene)) {
    raw = wrapper.EntitiesInScene.Entity;
  } else if (keys[0] === 'Ethanon' && isNode(wrapper.Ethanon)) {
    const root = wrapper.Ethanon;
    raw = isNode(root.EntitiesInScene) ? root.EntitiesInScene.Entity : root.Entity;
  }
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function isPlaceableEntity(raw: unknown): raw is RawPrefabEntity {
  if (!isNode(raw)) return false;
  // Accept an empty <EntityName> from older scenes; the editor now writes "(unnamed)" instead.
  if (raw.EntityName === undefined || typeof raw.EntityName === 'object') return false;
  const position = raw.Position;
  if (!isNode(position)) return false;
  return [position.x, position.y, position.z, position.angle]
    .every(value => Number.isFinite(Number(value ?? 0)));
}

/**
 * Reads `<Ethanon><Entity>`, `<Ethanon><EntitiesInScene><Entity>`, `<EntitiesInScene><Entity>`,
 * or loose `<Entity>` nodes.
 * Returns null when the text is anything else, or when any entity lacks a name or position.
 * Parent UIDs missing from the text are kept so the caller can match them against the target scene.
 */
export function parseClipboardEntities(text: string): EntityInstance[] | null {
  if (!text.includes('<Entity')) return null;

  const body = text.replace(/^\s*<\?xml[^>]*\?>/, '');
  const xml = `<${WRAPPER_TAG}>${body}</${WRAPPER_TAG}>`;

  try {
    if (XMLValidator.validate(xml) !== true) return null;
    const rawEntities = findRawEntities(parser.parse(xml)[WRAPPER_TAG]);
    if (rawEntities.length === 0 || !rawEntities.every(isPlaceableEntity)) return null;

    const entities = parsePrefabEntities(rawEntities);
    // As when loading a scene, world positions win: hand-copied XML may omit LocalPosition.
    return syncLocalPositions(entities, new Set(entities.map(e => e.editorEntityUID)));
  } catch {
    return null;
  }
}
