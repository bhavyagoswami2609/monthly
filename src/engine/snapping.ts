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

export type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

export interface ResizeSnapOptions {
  corner: ResizeCorner;
  rawBounds: SnapRect;
  targets: SnapRect[];
  aspectLocked?: boolean;
  aspectRatio?: number; // normalized width / height
  minWidth?: number;
  minHeight?: number;
  threshold?: number;
}

export interface ResizeSnapResult {
  bounds: SnapRect;
  guides: SnapGuide[];
}

// ~1.2% of sheet size (~2.5mm on A4): strong enough to feel magnetic, easy to pull past.
export const DEFAULT_SNAP_THRESHOLD = 0.012;
export const SAFE_MARGIN_X = 0.025;
export const SAFE_MARGIN_Y = 0.02;

function buildSnapCandidates(targets: SnapRect[]): {
  xCandidates: number[];
  yCandidates: number[];
} {
  const xCandidates: number[] = [0, SAFE_MARGIN_X, 0.5, 1 - SAFE_MARGIN_X, 1];
  const yCandidates: number[] = [0, SAFE_MARGIN_Y, 0.5, 1 - SAFE_MARGIN_Y, 1];

  for (const t of targets) {
    xCandidates.push(t.x, t.x + t.width / 2, t.x + t.width);
    yCandidates.push(t.y, t.y + t.height / 2, t.y + t.height);
  }

  return { xCandidates, yCandidates };
}

export function computeSnapPosition(
  rawX: number,
  rawY: number,
  width: number,
  height: number,
  targets: SnapRect[],
  threshold = DEFAULT_SNAP_THRESHOLD,
): SnapResult {
  const { xCandidates, yCandidates } = buildSnapCandidates(targets);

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

export function computeResizeSnap(options: ResizeSnapOptions): ResizeSnapResult {
  const {
    corner,
    rawBounds,
    targets,
    aspectLocked = true,
    minWidth = 0.02,
    minHeight = 0.02,
    threshold = DEFAULT_SNAP_THRESHOLD,
  } = options;

  const { xCandidates, yCandidates } = buildSnapCandidates(targets);

  const movingLeft = corner === 'nw' || corner === 'sw';
  const movingTop = corner === 'nw' || corner === 'ne';

  const anchorX = movingLeft ? rawBounds.x + rawBounds.width : rawBounds.x;
  const anchorY = movingTop ? rawBounds.y + rawBounds.height : rawBounds.y;
  const rawMovingX = movingLeft ? rawBounds.x : rawBounds.x + rawBounds.width;
  const rawMovingY = movingTop ? rawBounds.y : rawBounds.y + rawBounds.height;

  let bestDx = threshold + 1;
  let xGuide: number | null = null;
  for (const candidate of xCandidates) {
    const dist = Math.abs(rawMovingX - candidate);
    if (dist <= threshold && dist < bestDx) {
      const candWidth = movingLeft ? anchorX - candidate : candidate - anchorX;
      if (candidate >= -1e-4 && candidate <= 1 + 1e-4 && candWidth >= minWidth - 1e-4) {
        bestDx = dist;
        xGuide = Math.max(0, Math.min(1, candidate));
      }
    }
  }

  let bestDy = threshold + 1;
  let yGuide: number | null = null;
  for (const candidate of yCandidates) {
    const dist = Math.abs(rawMovingY - candidate);
    if (dist <= threshold && dist < bestDy) {
      const candHeight = movingTop ? anchorY - candidate : candidate - anchorY;
      if (candidate >= -1e-4 && candidate <= 1 + 1e-4 && candHeight >= minHeight - 1e-4) {
        bestDy = dist;
        yGuide = Math.max(0, Math.min(1, candidate));
      }
    }
  }

  if (xGuide === null && yGuide === null) {
    const centerGuides: SnapGuide[] = [];
    const centerX = rawBounds.x + rawBounds.width / 2;
    const nearCx = xCandidates.find((c) => Math.abs(centerX - c) <= threshold * 0.7);
    if (nearCx !== undefined) {
      centerGuides.push({ axis: 'x', pos: Math.max(0, Math.min(1, nearCx)) });
    }
    const centerY = rawBounds.y + rawBounds.height / 2;
    const nearCy = yCandidates.find((c) => Math.abs(centerY - c) <= threshold * 0.7);
    if (nearCy !== undefined) {
      centerGuides.push({ axis: 'y', pos: Math.max(0, Math.min(1, nearCy)) });
    }
    return { bounds: rawBounds, guides: centerGuides };
  }

  if (!aspectLocked) {
    let x = rawBounds.x;
    let width = rawBounds.width;
    let y = rawBounds.y;
    let height = rawBounds.height;
    const guides: SnapGuide[] = [];

    if (xGuide !== null) {
      if (movingLeft) {
        width = Math.max(minWidth, anchorX - xGuide);
        x = anchorX - width;
      } else {
        width = Math.max(minWidth, xGuide - anchorX);
        x = anchorX;
      }
      guides.push({ axis: 'x', pos: xGuide });
    }

    if (yGuide !== null) {
      if (movingTop) {
        height = Math.max(minHeight, anchorY - yGuide);
        y = anchorY - height;
      } else {
        height = Math.max(minHeight, yGuide - anchorY);
        y = anchorY;
      }
      guides.push({ axis: 'y', pos: yGuide });
    }

    return {
      bounds: { x, y, width, height },
      guides,
    };
  }

  // Aspect-locked resize: snap only the closer axis and derive the coupled dimension.
  const ratio =
    options.aspectRatio && Number.isFinite(options.aspectRatio) && options.aspectRatio > 0
      ? options.aspectRatio
      : rawBounds.height > 0
        ? rawBounds.width / rawBounds.height
        : 1;

  const snapXDominant = xGuide !== null && (yGuide === null || bestDx <= bestDy);
  const maxWidthAvail = movingLeft ? anchorX : 1 - anchorX;
  const maxHeightAvail = movingTop ? anchorY : 1 - anchorY;

  let width = rawBounds.width;
  let height = rawBounds.height;
  const guides: SnapGuide[] = [];

  if (snapXDominant && xGuide !== null) {
    const rawW = movingLeft ? anchorX - xGuide : xGuide - anchorX;
    width = Math.max(minWidth, Math.min(maxWidthAvail, rawW));
    height = width / ratio;
    if (height > maxHeightAvail) {
      height = maxHeightAvail;
      width = height * ratio;
    } else if (height < minHeight) {
      height = Math.min(maxHeightAvail, minHeight);
      width = height * ratio;
    }
    const finalXEdge = movingLeft ? anchorX - width : anchorX + width;
    if (Math.abs(finalXEdge - xGuide) <= 1e-4) {
      guides.push({ axis: 'x', pos: xGuide });
    }
    // Also surface a vertical guide when the coupled edge happens to land on a Y candidate.
    const finalYEdge = movingTop ? anchorY - height : anchorY + height;
    const coupledY = yCandidates.find((c) => Math.abs(finalYEdge - c) <= 2e-3);
    if (coupledY !== undefined) {
      guides.push({ axis: 'y', pos: Math.max(0, Math.min(1, coupledY)) });
    }
  } else if (yGuide !== null) {
    const rawH = movingTop ? anchorY - yGuide : yGuide - anchorY;
    height = Math.max(minHeight, Math.min(maxHeightAvail, rawH));
    width = height * ratio;
    if (width > maxWidthAvail) {
      width = maxWidthAvail;
      height = width / ratio;
    } else if (width < minWidth) {
      width = Math.min(maxWidthAvail, minWidth);
      height = width / ratio;
    }
    const finalYEdge = movingTop ? anchorY - height : anchorY + height;
    if (Math.abs(finalYEdge - yGuide) <= 1e-4) {
      guides.push({ axis: 'y', pos: yGuide });
    }
    const finalXEdge = movingLeft ? anchorX - width : anchorX + width;
    const coupledX = xCandidates.find((c) => Math.abs(finalXEdge - c) <= 2e-3);
    if (coupledX !== undefined) {
      guides.push({ axis: 'x', pos: Math.max(0, Math.min(1, coupledX)) });
    }
  }

  const x = movingLeft ? anchorX - width : anchorX;
  const y = movingTop ? anchorY - height : anchorY;

  // Show center alignment cues on any axis that didn't already snap on an edge.
  if (!guides.some((g) => g.axis === 'x')) {
    const centerX = x + width / 2;
    const nearCx = xCandidates.find((c) => Math.abs(centerX - c) <= threshold * 0.7);
    if (nearCx !== undefined) {
      guides.push({ axis: 'x', pos: Math.max(0, Math.min(1, nearCx)) });
    }
  }
  if (!guides.some((g) => g.axis === 'y')) {
    const centerY = y + height / 2;
    const nearCy = yCandidates.find((c) => Math.abs(centerY - c) <= threshold * 0.7);
    if (nearCy !== undefined) {
      guides.push({ axis: 'y', pos: Math.max(0, Math.min(1, nearCy)) });
    }
  }

  return {
    bounds: { x, y, width, height },
    guides,
  };
}
