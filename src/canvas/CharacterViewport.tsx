/* eslint react-hooks/immutability: off */
import { useEffect, useState } from "react";
import * as PIXI from 'pixi.js';
import { isTauri } from "@tauri-apps/api/core";
import { getCharacterBodySprite } from "../utils/character";
import { resolveImageUrl } from "../utils/resolveImageUrl";
import { useSceneStore } from "../store/sceneStore";
import { useCharacterRenderer } from "./useCharacterRenderer";
import { useViewportRefs } from "./useViewportRefs";
import { ViewportEyedropperOverlay } from "./ViewportEyedropperOverlay";
import { drawViewportGrid } from "./viewportGrid";
import { MAX_ZOOM } from "./viewportMath";
import type { Bounds } from "./viewportTypes";

const MIN_ZOOM = 0.05;
//zoom limit when fitting the character, so small ones are not blown up too much
const MAX_FIT_ZOOM = 3;


async function loadPixiExtras() {
  // The desktop app's security policy blocks the eval that Pixi uses by default.
  if (isTauri()) await import('pixi.js/unsafe-eval');
}

type Camera = { x: number; y: number; zoom: number };

/** Camera that centers a world point. */
function centerCamera(app: PIXI.Application, x: number, y: number, zoom: number): Camera {
  const { width, height } = app.screen;
  return { x: width / 2 - x * zoom, y: height / 2 - y * zoom, zoom };
}

/** Camera with the character filling half of the view, or the origin in the middle while none is drawn. */
function fitCharacter(app: PIXI.Application, bounds: Bounds | undefined): Camera {
  if (!bounds) return centerCamera(app, 0, 0, 1);
  const { width, height } = app.screen;
  const zoom = Math.min(width / bounds.width, height / bounds.height) * 0.5;
  return centerCamera(
    app,
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
    Math.max(MIN_ZOOM, Math.min(MAX_FIT_ZOOM, zoom)),
  );
}

/** Viewport of the open character, with its own canvas and camera. */
export function CharacterViewport({ characterPath }: { characterPath: string }) {
  const refs = useViewportRefs();
  const { containerRef } = refs;
  //null until pixi has started
  const [world, setWorld] = useState<PIXI.Container | null>(null);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [viewSize, setViewSize] = useState({ width: 0, height: 0 });
  const showGrid = useSceneStore(s => s.showGrid);
  const gridSize = useSceneStore(s => s.gridSize);

  const character = useSceneStore(s => s.projectCharacters.find(c=>{
   return c.relativePath===characterPath;
  }));
  const imgUrls = useSceneStore(s=> s.templateImageUrls);
  
  const bodySprite = getCharacterBodySprite(character?.objects);
  const bodyMissing = resolveImageUrl(imgUrls, bodySprite) === null;

  useEffect(()=>{
    
    const container = containerRef.current;
    if (!container) return;

    let closed = false;

    //open tab: Init pixi
    const app = new PIXI.Application();
    const ready = loadPixiExtras().then(()=> app.init({
      resizeTo: container, 
      backgroundColor: 0x1a1a2e, 
      preference: 'webgl'
    })).then(()=>{
      container.appendChild(app.canvas);
      
      const world = new PIXI.Container();
      app.stage.addChild(world);
      const grid = new PIXI.Graphics();
      world.addChild(grid);

      const canvas = app.canvas;
      canvas.addEventListener('pointerdown', (e)=>{
        canvas.setPointerCapture(e.pointerId);
      });

      canvas.addEventListener('pointermove', (e)=>{
        if (!canvas.hasPointerCapture(e.pointerId))
          return;

        const { movementX, movementY } = e;
        setCamera(c=> ({ ...c, x: c.x + movementX, y: c.y + movementY }));
      })

      canvas.addEventListener('wheel', (e)=>{
        e.preventDefault();
        const { deltaY, offsetX, offsetY } = e;
        if (deltaY === 0) return;
        setCamera(c=>{
          const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, deltaY < 0 ? c.zoom * 1.1 : c.zoom / 1.1));

          // The world point under the cursor
          const pointX = (offsetX - c.x) / c.zoom;
          const pointY = (offsetY - c.y) / c.zoom;

          // Move the world so that point stays under the cursor
          return { x: offsetX - pointX * zoom, y: offsetY - pointY * zoom, zoom };
        });
      }, {passive: false});

      canvas.addEventListener('dblclick', ()=> {
        //the map only holds the character
        const [bounds] = refs.boundsMapRef.current.values();
        setCamera(fitCharacter(app, bounds));
      });

      if (!closed) {
        refs.appRef.current = app;
        refs.gridRef.current = grid;
        setCamera(fitCharacter(app, undefined));
        setWorld(world);
      }
    });

    ready.catch(error=> console.error('[CharacterViewport] Pixi failed to start:', error));
    //run only if pixi started; a failed start is already logged above
    const whenReady = (action: ()=> void)=> ready.then(action, ()=> {});

    //resize canvas when the panel changes size
    const observer = new ResizeObserver(()=>{
      whenReady(()=> {
        if (closed) return;
        app.resize();
        setViewSize({ width: app.screen.width, height: app.screen.height });
      });
    });
    observer.observe(container);

    //close tab: wait init done then destroy
    return ()=>{  
      closed = true;
      refs.appRef.current = null;
      refs.gridRef.current = null;
      setWorld(null);
      observer.disconnect();
      whenReady(()=> app.destroy({removeView: true}, {children: true}));
    };
  }, [refs, containerRef]);

  //apply the camera
  useEffect(()=>{
    world?.position.set(camera.x, camera.y);
    world?.scale.set(camera.zoom);
  }, [world, camera]);

  //same background as the scene viewport, with the same grid settings
  useEffect(()=>{
    const grid = refs.gridRef.current;
    if (!world || !grid) return;
    if (showGrid) drawViewportGrid(grid, viewSize, camera, gridSize);
    else grid.clear();
  }, [refs, world, camera, viewSize, showGrid, gridSize]);

  const zoomToCharacter = (bounds: Bounds)=>{
    const app = refs.appRef.current;
    if (app) setCamera(fitCharacter(app, bounds));
  };

  useCharacterRenderer({ refs, world, camera, characterPath, onFirstDraw: zoomToCharacter });

  return (
    <div className="character-viewport relative h-full w-full overflow-hidden">
      <div ref={containerRef} title={characterPath} className="h-full w-full" />
      {bodyMissing && (
        <div className="absolute inset-0 flex items-center justify-center px-4 text-center text-xs pointer-events-none">
          {bodySprite ? `Body image not found: ${bodySprite}` : 'This character has no body image'}
        </div>
      )}
      <ViewportEyedropperOverlay refs={refs} />
    </div>
  );
}
