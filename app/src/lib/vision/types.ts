/** A detection in source pixels (the video's or canvas's own size). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  score: number;
}

/** Anything that turns a frame into boxes: the real model, or the simulator's ground truth. */
export interface Detector {
  name: string;
  detect(frame: HTMLVideoElement | HTMLCanvasElement): Promise<Box[]>;
}

export const VEHICLES = new Set(['car', 'truck', 'bus', 'motorcycle', 'bicycle']);

export function iou(a: Box, b: Box): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}
