import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import {
  AVATAR_THEMES,
  buildVideoCssFilter,
  resolveVirtualBackgroundDef,
} from './userPreferences';

let segmenterPromise = null;
let segmenterInstance = null;
let segmenterUnavailable = false;
let lastSegmenterTimestampMs = 0;

const bgImageCache = new Map();

function getOrLoadBackgroundImage(url) {
  if (!url || typeof Image === 'undefined') {
    return null;
  }
  const existing = bgImageCache.get(url);
  if (existing) {
    return existing.loaded ? existing.img : null;
  }
  const img = new Image();
  if (url.startsWith('http://') || url.startsWith('https://')) {
    img.crossOrigin = 'anonymous';
  }
  const entry = { img, loaded: false, failed: false };
  img.onload = () => {
    entry.loaded = true;
  };
  img.onerror = () => {
    entry.failed = true;
  };
  img.src = url;
  bgImageCache.set(url, entry);
  return null;
}

export async function getSelfieSegmenter() {
  if (segmenterInstance) {
    return segmenterInstance;
  }
  if (segmenterUnavailable) {
    return null;
  }
  if (segmenterPromise) {
    return segmenterPromise;
  }

  segmenterPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      try {
        segmenterInstance = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/models/selfie_segmenter.tflite',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
        return segmenterInstance;
      } catch {
        segmenterInstance = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/models/selfie_segmenter.tflite',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
        return segmenterInstance;
      }
    } catch {
      segmenterUnavailable = true;
      return null;
    }
  })();

  return segmenterPromise;
}

export function needsVideoPipeline(videoPrefs = {}) {
  if (!videoPrefs) {
    return false;
  }
  return Boolean(
    (videoPrefs.virtualBackground && videoPrefs.virtualBackground !== 'none') ||
      (videoPrefs.virtualAvatar && videoPrefs.virtualAvatar !== 'none') ||
      (videoPrefs.videoFilter && videoPrefs.videoFilter !== 'natural') ||
      (videoPrefs.videoEffect && videoPrefs.videoEffect !== 'none') ||
      videoPrefs.touchUpAppearance ||
      videoPrefs.lowLightAdjust
  );
}

function drawFittedMedia(ctx, source, srcW, srcH, dstW, dstH, { contain = false, mirror = false, expand = 0 } = {}) {
  if (!srcW || !srcH || !dstW || !dstH) {
    return { dx: 0, dy: 0, drawW: dstW, drawH: dstH };
  }
  const scale = contain ? Math.min(dstW / srcW, dstH / srcH) : Math.max(dstW / srcW, dstH / srcH);
  const drawW = srcW * scale + expand * 2;
  const drawH = srcH * scale + expand * 2;
  const dx = (dstW - drawW) / 2;
  const dy = (dstH - drawH) / 2;

  ctx.save();
  if (mirror) {
    ctx.translate(dstW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, dx, dy, drawW, drawH);
  ctx.restore();
  return { dx, dy, drawW, drawH };
}

function drawBackgroundLayer(ctx, width, height, videoPrefs, videoEl, mirrorVideo) {
  const bgDef = resolveVirtualBackgroundDef(videoPrefs);

  if (bgDef.kind === 'blur') {
    if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
      ctx.save();
      ctx.fillStyle = '#111317';
      ctx.fillRect(0, 0, width, height);
      ctx.filter = 'blur(16px) brightness(0.92)';
      drawFittedMedia(ctx, videoEl, videoEl.videoWidth, videoEl.videoHeight, width, height, {
        contain: Boolean(videoPrefs.originalRatio),
        mirror: mirrorVideo,
        expand: 24,
      });
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#2B3344');
      grad.addColorStop(1, '#111827');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
    return;
  }

  if (bgDef.kind === 'image' && bgDef.imageUrl) {
    const img = getOrLoadBackgroundImage(bgDef.imageUrl);
    if (img && img.complete && img.naturalWidth > 0) {
      drawFittedMedia(ctx, img, img.naturalWidth, img.naturalHeight, width, height, {
        contain: false,
        mirror: false,
      });
      return;
    }
  }

  if (bgDef.kind === 'gradient' && Array.isArray(bgDef.gradientColors)) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, bgDef.gradientColors[0]);
    grad.addColorStop(1, bgDef.gradientColors[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const fallbackGrad = ctx.createLinearGradient(0, 0, width, height);
  fallbackGrad.addColorStop(0, '#1B202C');
  fallbackGrad.addColorStop(1, '#10131A');
  ctx.fillStyle = fallbackGrad;
  ctx.fillRect(0, 0, width, height);
}

function drawCanvasVideoEffect(ctx, width, height, videoEffect) {
  if (!videoEffect || videoEffect === 'none') {
    return;
  }

  ctx.save();
  if (videoEffect === 'studio-light') {
    const cx = width * 0.5;
    const cy = height * 0.36;
    const rad = Math.max(width, height) * 0.65;
    const grad = ctx.createRadialGradient(cx, cy, width * 0.05, cx, cy, rad);
    grad.addColorStop(0, 'rgba(255, 248, 232, 0.22)');
    grad.addColorStop(0.5, 'rgba(255, 250, 240, 0.08)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (videoEffect === 'vignette') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const innerR = Math.min(width, height) * 0.28;
    const outerR = Math.max(width, height) * 0.72;
    const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.76)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (videoEffect === 'frame-glow') {
    const border = Math.max(3, Math.round(Math.min(width, height) * 0.01));
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.9)';
    ctx.lineWidth = border * 2;
    ctx.shadowColor = 'rgba(11, 92, 255, 0.85)';
    ctx.shadowBlur = Math.round(Math.min(width, height) * 0.08);
    ctx.strokeRect(border / 2, border / 2, width - border, height - border);
  }
  ctx.restore();
}

function drawVirtualAvatarCharacter(ctx, width, height, avatarId, avatarTheme, nowMs) {
  const palette = AVATAR_THEMES[avatarTheme] || AVATAR_THEMES.blue;
  const cx = width * 0.5;
  const bob = Math.sin(nowMs / 650) * Math.max(2, height * 0.008);
  const cy = height * 0.54 + bob;
  const scale = Math.min(width, height) / 360;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Soft studio shadow behind avatar
  const glow = ctx.createRadialGradient(0, -10, 10, 0, -10, 135);
  glow.addColorStop(0, palette.ring);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -10, 135, 0, Math.PI * 2);
  ctx.fill();

  if (avatarId === 'minimal-bot') {
    // AI Companion rounded bot silhouette
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.roundRect(-70, 38, 140, 100, 44);
    ctx.fill();

    ctx.fillStyle = palette.bg;
    ctx.beginPath();
    ctx.roundRect(-56, -86, 112, 98, 34);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(-42, -62, 84, 44, 18);
    ctx.fill();

    // Glowing eyes
    ctx.fillStyle = '#60A5FA';
    ctx.beginPath();
    ctx.arc(-18, -40, 7, 0, Math.PI * 2);
    ctx.arc(18, -40, 7, 0, Math.PI * 2);
    ctx.fill();

    // Smile arc
    ctx.strokeStyle = '#93C5FD';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -28, 13, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else if (avatarId === 'studio') {
    // Creator persona with studio headphones
    ctx.fillStyle = palette.bg;
    ctx.beginPath();
    ctx.roundRect(-84, 34, 168, 110, 52);
    ctx.fill();

    // Head
    ctx.fillStyle = '#F3D2B3';
    ctx.beginPath();
    ctx.arc(0, -34, 52, 0, Math.PI * 2);
    ctx.fill();

    // Hair cap
    ctx.fillStyle = '#1E1B4B';
    ctx.beginPath();
    ctx.arc(0, -48, 53, Math.PI, Math.PI * 2);
    ctx.fill();

    // Headphone band & earcups
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, -36, 58, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();

    ctx.fillStyle = palette.bg;
    ctx.beginPath();
    ctx.roundRect(-66, -54, 16, 40, 8);
    ctx.roundRect(50, -54, 16, 40, 8);
    ctx.fill();

    // Eyes & smile
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(-17, -34, 5, 0, Math.PI * 2);
    ctx.arc(17, -34, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#9A3412';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -20, 14, 0.18 * Math.PI, 0.82 * Math.PI);
    ctx.stroke();
  } else if (avatarId === 'focus') {
    // Minimalist sleek emblem portrait
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.arc(0, -6, 94, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = palette.bg;
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(0, -34, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 56, 52, Math.PI * 1.15, Math.PI * 1.85);
    ctx.fill();
  } else {
    // Classic expressive character portrait
    ctx.fillStyle = palette.bg;
    ctx.beginPath();
    ctx.roundRect(-82, 34, 164, 110, 54);
    ctx.fill();

    ctx.fillStyle = '#F5CFA8';
    ctx.beginPath();
    ctx.arc(0, -36, 52, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(0, -50, 52, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();

    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(-18, -34, 5.5, 0, Math.PI * 2);
    ctx.arc(18, -34, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#9A3412';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -20, 15, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  ctx.restore();
}

export function createVideoProcessor() {
  const fgCanvas = document.createElement('canvas');
  const fgCtx = fgCanvas.getContext('2d');
  const maskCanvas = document.createElement('canvas');
  const maskCtx = maskCanvas.getContext('2d');
  const softMaskCanvas = document.createElement('canvas');
  const softMaskCtx = softMaskCanvas.getContext('2d');
  let maskImageData = null;

  // Kick off background loading of MediaPipe ImageSegmenter immediately.
  getSelfieSegmenter().catch(() => {});

  return {
    renderFrame({
      videoEl,
      outCanvas,
      width = 640,
      height = 360,
      videoPrefs = {},
      generalPrefs = {},
      mirror = false,
      hasLiveVideo = true,
    }) {
      if (!outCanvas) {
        return;
      }
      if (outCanvas.width !== width || outCanvas.height !== height) {
        outCanvas.width = width;
        outCanvas.height = height;
      }
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) {
        return;
      }

      const cssFilter = buildVideoCssFilter(videoPrefs);
      const useAvatar = videoPrefs.virtualAvatar && videoPrefs.virtualAvatar !== 'none';
      const useBg = videoPrefs.virtualBackground && videoPrefs.virtualBackground !== 'none';
      const contain = Boolean(videoPrefs.originalRatio);

      outCtx.save();
      outCtx.clearRect(0, 0, width, height);

      if (useAvatar) {
        outCtx.filter = cssFilter;
        drawBackgroundLayer(outCtx, width, height, videoPrefs, videoEl, mirror);
        outCtx.filter = 'none';
        drawVirtualAvatarCharacter(
          outCtx,
          width,
          height,
          videoPrefs.virtualAvatar,
          generalPrefs.avatarTheme || 'blue',
          performance.now()
        );
        drawCanvasVideoEffect(outCtx, width, height, videoPrefs.videoEffect);
        outCtx.restore();
        return;
      }

      if (!hasLiveVideo || !videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
        drawBackgroundLayer(outCtx, width, height, videoPrefs, null, mirror);
        drawCanvasVideoEffect(outCtx, width, height, videoPrefs.videoEffect);
        outCtx.restore();
        return;
      }

      if (!useBg) {
        outCtx.fillStyle = '#0F1117';
        outCtx.fillRect(0, 0, width, height);
        outCtx.filter = cssFilter;
        drawFittedMedia(outCtx, videoEl, videoEl.videoWidth, videoEl.videoHeight, width, height, {
          contain,
          mirror,
        });
        outCtx.filter = 'none';
        drawCanvasVideoEffect(outCtx, width, height, videoPrefs.videoEffect);
        outCtx.restore();
        return;
      }

      // Draw Virtual Background layer first.
      drawBackgroundLayer(outCtx, width, height, videoPrefs, videoEl, mirror);

      // Prepare foreground person canvas.
      if (fgCanvas.width !== width || fgCanvas.height !== height) {
        fgCanvas.width = width;
        fgCanvas.height = height;
        softMaskCanvas.width = width;
        softMaskCanvas.height = height;
      }

      fgCtx.save();
      fgCtx.clearRect(0, 0, width, height);
      fgCtx.filter = cssFilter;
      drawFittedMedia(fgCtx, videoEl, videoEl.videoWidth, videoEl.videoHeight, width, height, {
        contain,
        mirror,
      });
      fgCtx.filter = 'none';

      let segmented = false;
      if (segmenterInstance) {
        try {
          const ts = Math.max(lastSegmenterTimestampMs + 1, Math.round(performance.now()));
          lastSegmenterTimestampMs = ts;

          segmenterInstance.segmentForVideo(videoEl, ts, (result) => {
            const masks = result?.confidenceMasks;
            if (!masks || masks.length === 0) {
              return;
            }
            const labels = segmenterInstance.getLabels?.() || [];
            let maskIdx = labels.findIndex((l) => /selfie|person|foreground/i.test(l));
            if (maskIdx < 0) {
              maskIdx = masks.length > 1 ? 1 : 0;
            }
            const mask = masks[maskIdx] || masks[0];
            const mW = mask.width;
            const mH = mask.height;
            if (!mW || !mH) {
              return;
            }
            const invert = masks.length === 1 && labels.length === 1 && /background/i.test(labels[0]);
            const data = mask.getAsFloat32Array();
            if (!data || data.length < mW * mH) {
              return;
            }

            if (maskCanvas.width !== mW || maskCanvas.height !== mH) {
              maskCanvas.width = mW;
              maskCanvas.height = mH;
              maskImageData = maskCtx.createImageData(mW, mH);
            } else if (!maskImageData) {
              maskImageData = maskCtx.createImageData(mW, mH);
            }

            const px = maskImageData.data;
            const total = mW * mH;
            for (let i = 0; i < total; i += 1) {
              const prob = invert ? 1 - data[i] : data[i];
              // Smooth ramp around threshold removes halo flicker around edges.
              let t = (prob - 0.25) / 0.47;
              if (t < 0) t = 0;
              else if (t > 1) t = 1;
              const smoothAlpha = Math.round(t * t * (3 - 2 * t) * 255);
              const off = i * 4;
              px[off] = 255;
              px[off + 1] = 255;
              px[off + 2] = 255;
              px[off + 3] = smoothAlpha;
            }
            maskCtx.putImageData(maskImageData, 0, 0);

            softMaskCtx.save();
            softMaskCtx.clearRect(0, 0, width, height);
            softMaskCtx.filter = 'blur(3.5px)';
            drawFittedMedia(softMaskCtx, maskCanvas, mW, mH, width, height, {
              contain,
              mirror,
            });
            softMaskCtx.restore();

            fgCtx.globalCompositeOperation = 'destination-in';
            fgCtx.drawImage(softMaskCanvas, 0, 0, width, height);
            fgCtx.globalCompositeOperation = 'source-over';
            segmented = true;
          });
        } catch {
          segmented = false;
        }
      } else {
        getSelfieSegmenter().catch(() => {});
      }

      fgCtx.restore();

      if (segmented) {
        outCtx.drawImage(fgCanvas, 0, 0, width, height);
      } else {
        // Fallback while WASM segmenter initializes (or if unavailable): still show filter + soft frame.
        outCtx.filter = cssFilter;
        if (videoPrefs.virtualBackground === 'blur') {
          outCtx.filter = `${cssFilter === 'none' ? '' : `${cssFilter} `}contrast(1.03)`.trim();
        }
        drawFittedMedia(outCtx, videoEl, videoEl.videoWidth, videoEl.videoHeight, width, height, {
          contain,
          mirror,
        });
        outCtx.filter = 'none';
      }

      drawCanvasVideoEffect(outCtx, width, height, videoPrefs.videoEffect);
      outCtx.restore();
    },
  };
}
