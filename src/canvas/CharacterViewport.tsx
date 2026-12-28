import { useEffect, useRef } from "react";
import * as PIXI from 'pixi.js';
import { isTauri } from "@tauri-apps/api/core";

const STAGE_SIZE: number = 2048;


async function loadPixiExtras() {
  // The desktop app's security policy blocks the eval that Pixi uses by default.
  if (isTauri()) await import('pixi.js/unsafe-eval');
}

/** Viewport of the open character, with its own canvas and camera. */
export function CharacterViewport({ characterPath }: { characterPath: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    
    const container = containerRef.current;
    if (!container) return;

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
      
      const { width, height } = app.screen;
      world.scale.set((Math.min(width, height) / STAGE_SIZE) * 0.9);
      world.position.set(width / 2, height / 2);

      const canvas = app.canvas;
      canvas.addEventListener('pointerdown', (e)=>{
        canvas.setPointerCapture(e.pointerId);
      });

      canvas.addEventListener('pointermove', (e)=>{
        if (!canvas.hasPointerCapture(e.pointerId))
          return;

        world.x += e.movementX;
        world.y += e.movementY;
      })

      canvas.addEventListener('wheel', (e)=>{
        e.preventDefault();
        const oldZoom = world.scale.x;
        const newZoom = e.deltaY < 0 ? oldZoom * 1.1 : oldZoom / 1.1;

        // The world point under the cursor
        const pointX = (e.offsetX - world.x) / oldZoom;
        const pointY = (e.offsetY - world.y) / oldZoom;

        world.scale.set(newZoom);

        // Move the world so that point stays under the cursor
        world.x = e.offsetX - pointX * newZoom;
        world.y = e.offsetY - pointY * newZoom;
      }, {passive: false});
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
      observer.disconnect();
      whenReady(()=> app.destroy({removeView: true}, {children: true}));
    };
  }, []);
  
  return (
    <div ref={containerRef} title={characterPath}  className="h-full w-full overflow-hidden" />
  );
}
