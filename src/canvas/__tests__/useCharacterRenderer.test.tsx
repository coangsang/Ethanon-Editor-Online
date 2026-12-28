// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import * as PIXI from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSceneStore } from '../../store/sceneStore';
import type { EntityTemplate, ProjectCharacterEntry, ProjectItemEntry } from '../../types';
import type { RenderTemplate } from '../renderTemplate';
import { useViewportRefs } from '../useViewportRefs';

const textures = vi.hoisted(() => ({
  revision: 0,
  loaded: new Set<string>(),
  drawn: [] as unknown[],
}));

vi.mock('../useViewportTextures', () => ({
  useViewportTextures: ({ refs }: { refs: { baseTextureMapRef: { current: Map<string, unknown> } } }) => {
    refs.baseTextureMapRef.current.clear();
    for (const file of textures.loaded) refs.baseTextureMapRef.current.set(file, {});
    return { textureRevision: textures.revision, getRenderFrame };
  },
}));
vi.mock('../useEntityCustomRenderer', () => ({ useEntityCustomRenderer: () => {} }));

import { createCharacterPreviewScene, useCharacterRenderer } from '../useCharacterRenderer';

function getRenderFrame(template: RenderTemplate) {
  textures.drawn.push(template);
  return {
    texture: PIXI.Texture.WHITE,
    layoutWidth: 100, layoutHeight: 200, frameWidth: 60, frameHeight: 150,
    offsetX: 10, offsetY: 20, pivotX: 0.5, pivotY: 0.75,
  };
}

const character = (name: string, properties: Record<string, string | number>) => ({
  name, relativePath: `allies/${name}`, objects: [{ name: 'character', properties }],
}) as unknown as ProjectCharacterEntry;

const items = [{
  name: 'npc-head.enml', relativePath: 'npc-head.enml',
  objects: [{ name: 'afro', properties: { name: 'Afro', type: 'head', secondaryType: 'hair', sprite: 'afro.png' } }],
}] as unknown as ProjectItemEntry[];

function renderPreview() {
  const world = new PIXI.Container();
  const onFirstDraw = vi.fn();
  const camera = { x: 0, y: 0, zoom: 1 };
  const hook = renderHook(({ path }) => {
    const refs = useViewportRefs();
    useCharacterRenderer({ refs, world, camera, characterPath: path, onFirstDraw });
    return refs;
  }, { initialProps: { path: 'allies/guard.character' } });
  return { ...hook, world, onFirstDraw };
}

beforeEach(() => {
  textures.revision = 0;
  textures.loaded = new Set(['body.png', 'rat.png']);
  textures.drawn = [];
  useSceneStore.setState({
    projectCharacters: [
      character('guard.character', { bodySprite: 'body.png', hairSprite: 'afro' }),
      character('rat.character', { bodySprite: 'rat.png' }),
      character('broken.character', { bodySprite: 'missing.png' }),
    ],
    projectItems: items,
    templates: {},
    templateAtlases: {},
    templateImageUrls: { 'body.png': 'body-url', 'rat.png': 'rat-url', 'afro.png': 'afro-url' },
  });
});

afterEach(() => {
  cleanup();
  useSceneStore.setState({ projectCharacters: [], projectItems: [], templates: {}, templateImageUrls: {} });
});

describe('useCharacterRenderer', () => {
  it('draws the composed character with its pivot at the world origin', () => {
    const { world, result, onFirstDraw } = renderPreview();

    expect(world.children).toHaveLength(1);
    expect(textures.drawn.at(-1)).toMatchObject({ spriteFile: 'body.png', compositeLayers: [{ spriteFile: 'afro.png' }] });
    // Pivot is at (50, 150) of the 100x200 layout, whose frame starts at (10, 20).
    const bounds = { x: -40, y: -130, width: 60, height: 150 };
    expect([...result.current.boundsMapRef.current.values()]).toEqual([bounds]);
    expect(onFirstDraw).toHaveBeenCalledExactlyOnceWith(bounds);
  });

  it('redraws after an edit without a second first draw, and leaves the scene alone', () => {
    const { world, onFirstDraw } = renderPreview();
    const { scene, historyIndex } = useSceneStore.getState();
    const before = world.children[0];

    act(() => useSceneStore.getState().updateCharacterProperties('npcs/allies/guard.character', { bodyColor: 0xffff0000 }));

    expect(world.children).toHaveLength(1);
    expect(world.children[0]).not.toBe(before);
    expect(textures.drawn.at(-1)).toMatchObject({ compositeBaseColor: 0xff0000 });
    expect(onFirstDraw).toHaveBeenCalledOnce();
    expect(useSceneStore.getState().scene).toBe(scene);
    expect(useSceneStore.getState().historyIndex).toBe(historyIndex);
  });

  it('replaces the character when the path changes and removes it on unmount', () => {
    const { world, rerender, unmount } = renderPreview();
    rerender({ path: 'allies/rat.character' });
    expect(world.children).toHaveLength(1);
    expect(textures.drawn.at(-1)).toMatchObject({ spriteFile: 'rat.png' });

    unmount();
    expect(world.children).toHaveLength(0);
  });

  it('draws nothing while the body image is loading or when it is missing', () => {
    textures.loaded = new Set();
    const { world, rerender, onFirstDraw } = renderPreview();
    expect(world.children).toHaveLength(0);

    textures.loaded = new Set(['body.png']);
    textures.revision = 1;
    rerender({ path: 'allies/guard.character' });
    expect(world.children).toHaveLength(1);

    rerender({ path: 'allies/broken.character' });
    expect(world.children).toHaveLength(0);
    expect(onFirstDraw).toHaveBeenCalledOnce();
  });

  it("cuts a body image without an atlas by the spawn entity's sprite cut", () => {
    const spawn = {
      name: 'character_spawn.ent', spriteFile: 'marker.png', spriteCut: { x: 4, y: 2 }, type: 'horizontal',
      pivotAdjust: { x: 0, y: 0 }, scale: { x: 4, y: 4 }, parallaxIntensity: 1, blendMode: 0,
    } as EntityTemplate;
    useSceneStore.setState({ templates: { 'character_spawn.ent': spawn } });
    renderPreview();
    expect(textures.drawn.at(-1)).toMatchObject({ spriteFile: 'body.png', spriteCut: { x: 4, y: 2 }, scale: { x: 1, y: 1 } });
  });

  it('uses an entity the scene draws as a character', () => {
    const [entity] = createCharacterPreviewScene('allies/guard.character').entities;
    expect(entity).toMatchObject({ entityName: 'character_spawn.ent', position: { x: 0, y: 0, z: 0 } });
    expect(entity.customData[0].value).toBe('npcs/allies/guard.character');
  });
});
