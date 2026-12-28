/* eslint react-hooks/immutability: off */
import { useEffect, useMemo, useRef } from 'react';
import type * as PIXI from 'pixi.js';
import { useSceneStore } from '../store/sceneStore';
import type { EntityInstance, EntityTemplate, SceneData } from '../types';
import { resolveEntityRenderTemplate } from './entityCustomRender';
import { useEntityCustomRenderer } from './useEntityCustomRenderer';
import { useViewportTextures } from './useViewportTextures';
import { applyEntityTransformToMesh, createEntityMesh, type ParallaxContext } from './viewportMath';
import type { Bounds, ViewportRefs } from './viewportTypes';

type UseCharacterRendererParams = {
  refs: ViewportRefs;
  /** Container the character is drawn in; null until Pixi has started. */
  world: PIXI.Container | null;
  camera: { x: number; y: number; zoom: number };
  characterPath: string;
  /** Called once per `world`, when a character is first drawn in it. */
  onFirstDraw: (bounds: Bounds) => void;
};

const PREVIEW_UID = 'character-preview';

const NO_PARALLAX: ParallaxContext = {
  globalParallaxIntensity: 0,
  screenWidth: 1,
  originPxX: 0,
  originPxY: 0,
};

// The camera only matters to parallax, which the preview does not have.
const ORIGIN_CAMERA = { x: 0, y: 0, zoom: 1 };

// Only the preview's own images are loaded; the scene viewport also loads those of every template.
const NO_TEMPLATES: Record<string, EntityTemplate> = {};

/**
 * Stand-in for a scene entity that spawns the character, so the scene's own
 * rendering code can draw it. It is never added to the scene. Referencing the
 * `.ent` file gives a body image without an atlas that entity's sprite cut.
 */
export function createCharacterPreviewScene(characterPath: string): SceneData & { entities: [EntityInstance] } {
  return {
    properties: {
      ambient: { r: 1, g: 1, b: 1 },
      lightIntensity: 1,
      zAxisDirection: { x: 0, y: -1 },
      parallaxIntensity: 0,
    },
    entities: [{
      id: 0,
      entityName: 'character_spawn.ent',
      inlineEntityData: { FileName: 'character_spawn.ent' },
      editorEntityUID: PREVIEW_UID,
      position: { x: 0, y: 0, z: 0 },
      angle: 0,
      spriteFrame: 0,
      hide: false,
      flipX: false,
      flipY: false,
      customData: [{ name: 'fileName', type: 'string', value: `npcs/${characterPath}` }],
    }],
  };
}

/**
 * Draws one character with its pivot at the world origin, composed like in the
 * scene viewport. Unlike the scene it has no ambient light and ignores the
 * per-entity visibility toggles.
 *
 * `useEntityMeshRenderer` is not reused: it fills a spatial index that the whole
 * app shares, so a second instance would replace the scene's entries.
 */
export function useCharacterRenderer({ refs, world, camera, characterPath, onFirstDraw }: UseCharacterRendererParams) {
  const characters = useSceneStore(s => s.projectCharacters);
  const items = useSceneStore(s => s.projectItems);
  const templates = useSceneStore(s => s.templates);
  const templateAtlases = useSceneStore(s => s.templateAtlases);
  const templateImageUrls = useSceneStore(s => s.templateImageUrls);

  const scene = useMemo(() => createCharacterPreviewScene(characterPath), [characterPath]);
  const renderContext = useMemo(
    () => ({ characters, items, templates, templateAtlases, templateImageUrls }),
    [characters, items, templates, templateAtlases, templateImageUrls],
  );

  const { textureRevision, getRenderFrame } = useViewportTextures({
    refs,
    sceneEntities: scene.entities,
    templates: NO_TEMPLATES,
    templateAtlases,
    templateImageUrls,
    customRenderContext: renderContext,
  });

  const onFirstDrawRef = useRef(onFirstDraw);
  useEffect(() => {
    onFirstDrawRef.current = onFirstDraw;
  }, [onFirstDraw]);
  const drawnWorldRef = useRef<PIXI.Container | null>(null);

  useEffect(() => {
    if (!world) return;
    const [entity] = scene.entities;
    const template = resolveEntityRenderTemplate(entity, templates, renderContext);
    // Without a body image the template is that of the spawn entity itself, whose image is never loaded here.
    if (!template || !refs.baseTextureMapRef.current.has(template.spriteFile)) return;

    const frame = getRenderFrame(template, 0);
    const mesh = createEntityMesh(frame.texture, false);
    const { bounds } = applyEntityTransformToMesh(mesh, entity, template, frame, ORIGIN_CAMERA, false, NO_PARALLAX);
    world.addChild(mesh);

    const meshes = refs.spriteMapRef.current;
    const boundsMap = refs.boundsMapRef.current;
    meshes.set(PREVIEW_UID, mesh);
    boundsMap.set(PREVIEW_UID, bounds);
    if (drawnWorldRef.current !== world) {
      drawnWorldRef.current = world;
      onFirstDrawRef.current(bounds);
    }

    return () => {
      meshes.delete(PREVIEW_UID);
      boundsMap.delete(PREVIEW_UID);
      mesh.destroy();
    };
  }, [refs, world, scene, templates, renderContext, getRenderFrame, textureRevision]);

  // After the mesh effect, which stores the bounds the labels are placed by.
  useEntityCustomRenderer({
    refs,
    camera,
    scene,
    characters,
    textureRevision,
    appReadyRevision: world ? 1 : 0,
  });
}
