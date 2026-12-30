export interface SnapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  pos: number; // normalized 0..1
}

export interface SnapResult {
  x: number;
  y: number;
  guides: SnapGuide[];
}

// ~1.2% of sheet size (~2.5mm on A4): strong enough to feel magnetic, easy to pull past.
export const DEFAULT_SNAP_THRESHOLD = 0.012;

export function computeSnapPosition(
  rawX: number,
  rawY: number,
  width: number,
  height: number,
  targets: SnapRect[],
  threshold = DEFAULT_SNAP_THRESHOLD,
): SnapResult {
  const xCandidates: number[] = [0, 0.5, 1];
  const yCandidates: number[] = [0, 0.5, 1];

  for (const t of targets) {
    xCandidates.push(t.x, t.x + t.width / 2, t.x + t.width);
    yCandidates.push(t.y, t.y + t.height / 2, t.y + t.height);
  }

  const movingXAnchors = [0, width / 2, width];
  const movingYAnchors = [0, height / 2, height];

  let bestDx = threshold + 1;
  let snappedX = rawX;
  let xGuide: number | null = null;

  for (const target of xCandidates) {
    for (const anchor of movingXAnchors) {
      const dist = Math.abs(rawX + anchor - target);
      if (dist <= threshold && dist < bestDx) {
        const candidateX = target - anchor;
        if (candidateX >= -1e-4 && candidateX + width <= 1 + 1e-4) {
          bestDx = dist;
          snappedX = Math.max(0, Math.min(1 - width, candidateX));
          xGuide = target;
        }
      }
    }
  }

  let bestDy = threshold + 1;
  let snappedY = rawY;
  let yGuide: number | null = null;

  for (const target of yCandidates) {
    for (const anchor of movingYAnchors) {
      const dist = Math.abs(rawY + anchor - target);
      if (dist <= threshold && dist < bestDy) {
        const candidateY = target - anchor;
        if (candidateY >= -1e-4 && candidateY + height <= 1 + 1e-4) {
          bestDy = dist;
          snappedY = Math.max(0, Math.min(1 - height, candidateY));
          yGuide = target;
        }
      }
    }
  }

  const guides: SnapGuide[] = [];
  if (xGuide !== null) guides.push({ axis: 'x', pos: xGuide });
  if (yGuide !== null) guides.push({ axis: 'y', pos: yGuide });

  return { x: snappedX, y: snappedY, guides };
}
