/* eslint react-hooks/immutability: off */
import { useCallback, useEffect, useState } from "react";
import * as PIXI from 'pixi.js';
import { isTauri } from "@tauri-apps/api/core";
import { getCharacterBodySprite } from "../utils/character";
import { resolveImageUrl } from "../utils/resolveImageUrl";
import { useSceneStore } from "../store/sceneStore";
import { useCharacterRenderer } from "./useCharacterRenderer";
import { useViewportRefs } from "./useViewportRefs";
import { ViewportEyedropperOverlay } from "./ViewportEyedropperOverlay";
import { MAX_ZOOM } from "./viewportMath";
import type { Bounds } from "./viewportTypes";

const STAGE_SIZE: number = 2048;
const MIN_ZOOM = 0.05;
//zoom limit of the first view, so small characters are not blown up too much
const MAX_FIRST_ZOOM = 3;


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

/** Camera that shows the whole frame. */
function fitFrame(app: PIXI.Application): Camera {
  const { width, height } = app.screen;
  return centerCamera(app, 0, 0, (Math.min(width, height) / STAGE_SIZE) * 0.9);
}

/** Viewport of the open character, with its own canvas and camera. */
export function CharacterViewport({ characterPath }: { characterPath: string }) {
  const refs = useViewportRefs();
  const { containerRef } = refs;
  //null until pixi has started
  const [world, setWorld] = useState<PIXI.Container | null>(null);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });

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
      const half = STAGE_SIZE/2;
      
      const frame = new PIXI.Graphics();
      frame.rect(-half, -half, STAGE_SIZE, STAGE_SIZE);
      frame.fill(0x202038);
      frame.stroke({ width: 8, color: 0x8890c0 });
      world.addChild(frame);
      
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

      canvas.addEventListener('dblclick', ()=> setCamera(fitFrame(app)));

      if (!closed) {
        refs.appRef.current = app;
        setCamera(fitFrame(app));
        setWorld(world);
      }
    });

    ready.catch(error=> console.error('[CharacterViewport] Pixi failed to start:', error));
    //run only if pixi started; a failed start is already logged above
    const whenReady = (action: ()=> void)=> ready.then(action, ()=> {});

    //resize canvas when the panel changes size
    const observer = new ResizeObserver(()=>{
      whenReady(()=> app.resize());
    });
    observer.observe(container);

    //close tab: wait init done then destroy
    return ()=>{  
      closed = true;
      refs.appRef.current = null;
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

  //start with the character filling half of the view
  const zoomToCharacter = useCallback((bounds: Bounds)=>{
    const app = refs.appRef.current;
    if (!app) return;
    const { width, height } = app.screen;
    const zoom = Math.min(width / bounds.width, height / bounds.height) * 0.5;
    setCamera(centerCamera(
      app,
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
      Math.max(MIN_ZOOM, Math.min(MAX_FIRST_ZOOM, zoom)),
    ));
  }, [refs]);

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
