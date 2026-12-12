export const SABHA_DOT_PALETTE = [
  { color: '#D85A43', rgb: [216, 90, 67] }, // Terracotta Coral
  { color: '#D9B15F', rgb: [217, 177, 95] }, // Warm Ochre Gold
  { color: '#7FA697', rgb: [127, 166, 151] }, // Architectural Sage
  { color: '#1B2432', rgb: [27, 36, 50] }, // Deep Slate Navy
];

export function nearestSabhaDotIndex(r, g, b) {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < SABHA_DOT_PALETTE.length; i += 1) {
    const [dr, dg, db] = SABHA_DOT_PALETTE[i].rgb;
    const dist = (r - dr) * (r - dr) + (g - dg) * (g - dg) + (b - db) * (b - db);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function easeOutCubic(x) {
  const c = Math.min(1, Math.max(0, x));
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(x) {
  const c = Math.min(1, Math.max(0, x));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutBackSoft(x) {
  const c = Math.min(1, Math.max(0, x));
  const c1 = 1.25;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

/**
 * Slices an offscreen canvas bitmap into small mosaic pieces with deterministic scatter and arc reassembly trajectories.
 */
function sliceCanvasIntoPieces(offscreen, srcW, srcH, cellW, cellH, options = {}) {
  const { minAlpha = 36, minOpaque = 4, scatterBoost = 0 } = options;
  const octx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!octx) return [];

  const { data } = octx.getImageData(0, 0, srcW, srcH);
  const pieces = [];
  const halfW = srcW / 2;
  const halfH = srcH / 2;
  const maxDim = Math.max(srcW, srcH);

  for (let sy = 0; sy < srcH; sy += cellH) {
    for (let sx = 0; sx < srcW; sx += cellW) {
      const tileW = Math.min(cellW, srcW - sx);
      const tileH = Math.min(cellH, srcH - sy);

      let opaqueCount = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;

      for (let py = sy; py < sy + tileH; py += 2) {
        for (let px = sx; px < sx + tileW; px += 2) {
          const offset = (py * srcW + px) * 4;
          if (data[offset + 3] > minAlpha) {
            opaqueCount += 1;
            sumR += data[offset];
            sumG += data[offset + 1];
            sumB += data[offset + 2];
          }
        }
      }

      if (opaqueCount < minOpaque) continue;

      const dotIdx = nearestSabhaDotIndex(
        sumR / opaqueCount,
        sumG / opaqueCount,
        sumB / opaqueCount
      );

      const relX = (sx + tileW / 2 - halfW) / srcW;
      const relY = (sy + tileH / 2 - halfH) / srcH;
      const angle = Math.atan2(relY, relX);
      const distNorm = Math.min(1, Math.hypot((sx + tileW / 2 - halfW) / maxDim, (sy + tileH / 2 - halfH) / maxDim) * 1.9);

      const hash = Math.sin((sx + 13) * 12.9898 + (sy + 7) * 78.233) * 43758.5453;
      const randA = hash - Math.floor(hash);
      const hashB = Math.sin((sx + 31) * 39.346 + (sy + 19) * 11.135) * 24634.6345;
      const randB = hashB - Math.floor(hashB);

      const scatterAngle = angle + (randA - 0.5) * 1.15;
      const scatterDist = 0.24 + scatterBoost + distNorm * 0.42 + randB * 0.26;

      pieces.push({
        sx,
        sy,
        tileW,
        tileH,
        relX,
        relY,
        wNorm: tileW / srcW,
        hNorm: tileH / srcH,
        dotIdx,
        scatterAngle,
        scatterDist,
        spinStart: (randA - 0.5) * Math.PI * 2.4,
        tiltFreq: 1.5 + randB * 1.8,
        floatPhase: randA * Math.PI * 2,
        reassembleDelay: distNorm * 0.26 + randB * 0.08,
      });
    }
  }

  return pieces;
}

/**
 * Slices a loaded transparent Sabha logo image into small mosaic pieces.
 */
export function buildSabhaLogoPieces(img, gridDivisor = 30) {
  const srcSize = img.naturalWidth || 840;
  const offscreen = document.createElement('canvas');
  offscreen.width = srcSize;
  offscreen.height = srcSize;
  const octx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!octx) return { offscreen, pieces: [], srcSize };

  octx.drawImage(img, 0, 0, srcSize, srcSize);
  const cellSize = Math.max(20, Math.round(srcSize / gridDivisor));
  const pieces = sliceCanvasIntoPieces(offscreen, srcSize, srcSize, cellSize, cellSize);

  return { offscreen, pieces, srcSize };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draws a transparent frosted replica of the Sabha Login card onto an offscreen canvas
 * at the card's exact dimensions and slices it into crisp shattering glass/UI shards.
 */
export function buildSabhaCardMosaic(width, height) {
  const cardW = Math.max(240, Math.round(width));
  const cardH = Math.max(300, Math.round(height));
  const offscreen = document.createElement('canvas');
  offscreen.width = cardW;
  offscreen.height = cardH;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { offscreen, pieces: [], cardW, cardH };

  const pad = cardW < 360 ? 20 : 28;
  const innerW = cardW - pad * 2;
  const cardRadius = cardW < 360 ? 20 : 24;

  // Sheer translucent glass fill so all card shards catch light while staying transparent.
  drawRoundedRectPath(ctx, 1, 1, cardW - 2, cardH - 2, cardRadius);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = 'rgba(21, 32, 46, 0.2)';
  ctx.stroke();

  // Segmented Tabs Bar (Sign in | Create account)
  const tabsY = pad;
  const tabsH = 44;
  drawRoundedRectPath(ctx, pad, tabsY, innerW, tabsH, 12);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(21, 32, 46, 0.1)';
  ctx.stroke();

  const tabInnerW = (innerW - 8) / 2;
  drawRoundedRectPath(ctx, pad + 4, tabsY + 4, tabInnerW, tabsH - 8, 9);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.fill();

  ctx.font = '600 13px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#15202E';
  ctx.fillText('Sign in', pad + 4 + tabInnerW / 2, tabsY + tabsH / 2);
  ctx.fillStyle = '#4B5563';
  ctx.fillText('Create account', pad + 4 + tabInnerW * 1.5, tabsY + tabsH / 2);

  // Heading & Subtitle
  const headY = tabsY + tabsH + 24;
  ctx.textAlign = 'left';
  ctx.font = '700 24px Inter, sans-serif';
  ctx.fillStyle = '#15202E';
  ctx.fillText('Welcome back', pad, headY + 10);
  ctx.font = '500 13px Inter, sans-serif';
  ctx.fillStyle = '#4B5563';
  ctx.fillText('Sign in to continue to Sabha', pad, headY + 34);

  // Email Field
  const field1Y = headY + 62;
  ctx.font = '600 13px Inter, sans-serif';
  ctx.fillStyle = '#15202E';
  ctx.fillText('Email', pad, field1Y);
  drawRoundedRectPath(ctx, pad, field1Y + 14, innerW, 46, 12);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(21, 32, 46, 0.18)';
  ctx.stroke();

  // Password Field
  const field2Y = field1Y + 78;
  ctx.fillStyle = '#15202E';
  ctx.fillText('Password', pad, field2Y);
  drawRoundedRectPath(ctx, pad, field2Y + 14, innerW, 46, 12);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(21, 32, 46, 0.18)';
  ctx.stroke();

  // Primary Blue Submit CTA Pill
  const btnY = Math.min(cardH - pad - 46, field2Y + 80);
  drawRoundedRectPath(ctx, pad, btnY, innerW, 46, 23);
  ctx.fillStyle = '#0071E3';
  ctx.fill();
  ctx.font = '600 14px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('Sign in', pad + innerW / 2, btnY + 23);

  const cellW = Math.max(32, Math.round(cardW / 10));
  const cellH = Math.max(32, Math.round(cardH / 10));
  const pieces = sliceCanvasIntoPieces(offscreen, cardW, cardH, cellW, cellH, {
    minAlpha: 18,
    minOpaque: 2,
    scatterBoost: 0.06,
  });

  return { offscreen, pieces, cardW, cardH };
}
