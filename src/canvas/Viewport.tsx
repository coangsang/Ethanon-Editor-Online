import { useCallback, useMemo, useState } from 'react';
import { useSceneStore } from '../store/sceneStore';
import { useEntityMeshRenderer } from './useEntityMeshRenderer';
import { useEntityCustomRenderer } from './useEntityCustomRenderer';
import { usePixiStage } from './usePixiStage';
import { usePlacePreviewRenderer } from './usePlacePreviewRenderer';
import { hasSelectionGestureInProgress, useViewportInteractions } from './useViewportInteractions';
import { useEntityClipboard } from './useEntityClipboard';
import { useViewportRefs } from './useViewportRefs';
import { useViewportSelection } from './useViewportSelection';
import { ViewportStatsOverlay } from './ViewportStatsOverlay';
import { ViewportRuntimeOverlay } from './ViewportRuntimeOverlay';
import { ViewportZoomControls } from './ViewportZoomControls';
import { ViewportEyedropperOverlay } from './ViewportEyedropperOverlay';
import { useShownCharacterPath } from '../store/workspaceTabs';
import { ViewportCursorCoordinates } from './ViewportCursorCoordinates';
import { useViewportTextures } from './useViewportTextures';
import { useCollisionRenderer } from './useCollisionRenderer';

export function Viewport() {
  const refs = useViewportRefs();
  const { containerRef } = refs;

  const camera = useSceneStore(s => s.camera);
  const focusEntityRequest = useSceneStore(s => s.focusEntityRequest);
  const fitSceneRequest = useSceneStore(s => s.fitSceneRequest);
  const scene = useSceneStore(s => s.scene);
  const selectedUIDs = useSceneStore(s => s.selectedUIDs);
  const tool = useSceneStore(s => s.tool);
  const placingTemplate = useSceneStore(s => s.placingTemplate);
  const templates = useSceneStore(s => s.templates);
  const latestCharacters = useSceneStore(s => s.projectCharacters);
  const projectItems = useSceneStore(s => s.projectItems);
  const customRenderSettings = useSceneStore(s => s.customRenderSettings);
  const templateAtlases = useSceneStore(s => s.templateAtlases);
  const templateImageUrls = useSceneStore(s => s.templateImageUrls);
  const showGrid = useSceneStore(s => s.showGrid);
  const snapToGrid = useSceneStore(s => s.snapToGrid);
  const showParticles = useSceneStore(s => s.showParticles);
  const showCollisions = useSceneStore(s => s.showCollisions);
  const parallaxOriginNormalized = useSceneStore(s => s.parallaxOriginNormalized);
  const parallaxPreviewActive = useSceneStore(s => s.parallaxPreviewActive);

  const isShown = useShownCharacterPath() === null;
  // Behind the character tab the scene keeps the characters it was last drawn with: redrawing it
  // for every edit made in that tab is slow. It catches up when it is shown again.
  const [projectCharacters, setProjectCharacters] = useState(latestCharacters);
  if (isShown && projectCharacters !== latestCharacters) setProjectCharacters(latestCharacters);

  const setCamera = useSceneStore(s => s.setCamera);
  const addEntity = useSceneStore(s => s.addEntity);
  const updateWorldTransform = useSceneStore(s => s.updateWorldTransform);
  const setParallaxOriginNormalized = useSceneStore(s => s.setParallaxOriginNormalized);

  // Textures load every custom layer regardless of viewport visibility, so toggling it never reloads them.
  const textureLoadContext = useMemo(
    () => ({ characters: projectCharacters, items: projectItems, templateImageUrls, templateAtlases, templates }),
    [projectCharacters, projectItems, templateImageUrls, templateAtlases, templates],
  );
  const customRenderContext = useMemo(
    () => ({ ...textureLoadContext, settings: customRenderSettings }),
    [textureLoadContext, customRenderSettings],
  );

  const { viewportSize, appReadyRevision, runtimeState, retryViewport } = usePixiStage({ refs, camera, showGrid });
  const { textureRevision, getRenderFrame } = useViewportTextures({
    refs,
    sceneEntities: scene.entities,
    templates,
    templateAtlases,
    templateImageUrls,
    placingTemplate,
    customRenderContext: textureLoadContext,
  });
  const { onEntityPointerDown, onStartGizmoDrag, onViewportClick, zoomIn, zoomOut, resetZoom } = useViewportInteractions({
    refs,
    appReadyRevision,
    setCamera,
    addEntity,
    updateWorldTransform,
    setParallaxOriginNormalized,
  });

  const isSelectionGestureActive = useCallback(() => hasSelectionGestureInProgress(refs), [refs]);
  useEntityClipboard(containerRef, isSelectionGestureActive);

  useEntityMeshRenderer({
    refs,
    camera,
    scene,
    templates,
    templateAtlases,
    textureRevision,
    appReadyRevision,
    getRenderFrame,
    parallaxOriginNormalized,
    parallaxPreviewActive,
    showParticles,
    viewportSize,
    onEntityPointerDown,
    customRenderContext,
  });

  useEntityCustomRenderer({
    refs,
    camera,
    scene,
    characters: projectCharacters,
    settings: customRenderSettings,
    textureRevision,
    appReadyRevision,
  });

  useCollisionRenderer({
    refs,
    scene,
    templates,
    selectedUIDs,
    showCollisions,
    camera,
    viewportSize,
    parallaxOriginNormalized,
    parallaxPreviewActive,
    appReadyRevision,
  });

  usePlacePreviewRenderer({
    refs,
    camera,
    placingTemplate,
    templates,
    snapToGrid,
    textureRevision,
    getRenderFrame,
    parallaxIntensity: scene.properties.parallaxIntensity,
    parallaxOriginNormalized,
    parallaxPreviewActive,
    ambient: scene.properties.ambient,
  });

  useViewportSelection({
    refs,
    camera,
    focusEntityRequest,
    fitSceneRequest,
    scene,
    selectedUIDs,
    tool,
    parallaxOriginNormalized,
    parallaxPreviewActive,
    viewportSize,
    appReadyRevision,
    setCamera,
    onStartGizmoDrag,
  });

  const cursorStyle =
    placingTemplate ? 'crosshair' :
    tool === 'grab' ? 'grab' :
    tool === 'move' ? 'default' :
    tool === 'rotate' ? 'crosshair' :
    'default';

  return (
    <div className="relative w-full h-full">
      <div
        ref={containerRef}
        className="w-full h-full"
        style={{ cursor: cursorStyle }}
        onClick={onViewportClick}
      />
      <ViewportZoomControls onZoomIn={zoomIn} onZoomOut={zoomOut} onResetZoom={resetZoom} />
      <ViewportCursorCoordinates refs={refs} appReadyRevision={appReadyRevision} />
      <ViewportStatsOverlay refs={refs} />
      {isShown && <ViewportEyedropperOverlay refs={refs} />}
      <ViewportRuntimeOverlay runtimeState={runtimeState} onRetry={retryViewport} />
    </div>
  );
}
