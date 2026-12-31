import type * as PIXI from 'pixi.js';
import { computeAdaptiveGridStep } from './viewportMath';

/** Draws the grid lines and origin axes that cover the view, in world coordinates. */
export function drawViewportGrid(
  grid: PIXI.Graphics,
  { width, height }: { width: number; height: number },
  camera: { x: number; y: number; zoom: number },
  gridSize: number,
) {
  grid.clear();
  const zoom = Math.max(0.001, camera.zoom);
  const { majorStep, minorStep } = computeAdaptiveGridStep(gridSize, zoom);

  // Scale-independent line thickness (1px on screen for all grid lines)
  const mainLineWidth = 1 / zoom;

  const viewW = width / zoom;
  const viewH = height / zoom;
  const viewLeft = -camera.x / zoom;
  const viewTop = -camera.y / zoom;
  const viewRight = viewLeft + viewW;
  const viewBottom = viewTop + viewH;

  // 1. Minor grid lines (if active)
  if (minorStep) {
    const startX = (Math.floor(viewLeft / minorStep) - 1) * minorStep;
    const endX = (Math.ceil(viewRight / minorStep) + 1) * minorStep;
    const startY = (Math.floor(viewTop / minorStep) - 1) * minorStep;
    const endY = (Math.ceil(viewBottom / minorStep) + 1) * minorStep;

    for (let x = startX; x <= endX; x += minorStep) {
      if (Math.abs(x) < 0.001) continue;
      const rem = Math.abs(x % majorStep);
      if (rem < 0.001 || Math.abs(rem - majorStep) < 0.001) continue;
      grid.moveTo(x, startY);
      grid.lineTo(x, endY);
    }
    for (let y = startY; y <= endY; y += minorStep) {
      if (Math.abs(y) < 0.001) continue;
      const rem = Math.abs(y % majorStep);
      if (rem < 0.001 || Math.abs(rem - majorStep) < 0.001) continue;
      grid.moveTo(startX, y);
      grid.lineTo(endX, y);
    }
    grid.stroke({ width: mainLineWidth, color: 0x25293d, alpha: 0.45 });
  }

  // 2. Major grid lines
  const startMajorX = (Math.floor(viewLeft / majorStep) - 1) * majorStep;
  const endMajorX = (Math.ceil(viewRight / majorStep) + 1) * majorStep;
  const startMajorY = (Math.floor(viewTop / majorStep) - 1) * majorStep;
  const endMajorY = (Math.ceil(viewBottom / majorStep) + 1) * majorStep;

  for (let x = startMajorX; x <= endMajorX; x += majorStep) {
    if (Math.abs(x) < 0.001) continue; // Skip X = 0 (Y Axis)
    grid.moveTo(x, startMajorY);
    grid.lineTo(x, endMajorY);
  }
  for (let y = startMajorY; y <= endMajorY; y += majorStep) {
    if (Math.abs(y) < 0.001) continue; // Skip Y = 0 (X Axis)
    grid.moveTo(startMajorX, y);
    grid.lineTo(endMajorX, y);
  }
  grid.stroke({ width: mainLineWidth, color: 0x3b4262, alpha: 0.85 });

  // 3. Origin Axes (X = 0, Y = 0) - Simple, clean 1px lines with soft opacity
  // X Axis (Y = 0) - Soft Red
  if (0 >= startMajorY && 0 <= endMajorY) {
    grid.moveTo(startMajorX, 0);
    grid.lineTo(endMajorX, 0);
    grid.stroke({ width: mainLineWidth, color: 0xe55353, alpha: 0.65 });
  }

  // Y Axis (X = 0) - Soft Green
  if (0 >= startMajorX && 0 <= endMajorX) {
    grid.moveTo(0, startMajorY);
    grid.lineTo(0, endMajorY);
    grid.stroke({ width: mainLineWidth, color: 0x34d399, alpha: 0.65 });
  }
}
