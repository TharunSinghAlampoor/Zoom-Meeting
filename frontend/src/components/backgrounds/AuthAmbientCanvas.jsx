import { useEffect, useRef } from 'react';
import {
  buildSabhaLogoPieces,
  easeInOutCubic,
  easeOutBackSoft,
  easeOutCubic,
} from '../../utils/logoMosaic';

const AMBIENT_FIELDS = [
  { cx: 0.16, cy: 0.24, rx: 0.07, ry: 0.05, speedX: 0.2, speedY: 0.16, phase: 0.0, radius: 0.45, rgb: '216, 90, 67', alpha: 0.1 },
  { cx: 0.84, cy: 0.2, rx: 0.06, ry: 0.06, speedX: 0.17, speedY: 0.22, phase: 1.8, radius: 0.44, rgb: '217, 177, 95', alpha: 0.11 },
  { cx: 0.78, cy: 0.82, rx: 0.08, ry: 0.06, speedX: 0.19, speedY: 0.15, phase: 3.1, radius: 0.46, rgb: '127, 166, 151', alpha: 0.11 },
  { cx: 0.22, cy: 0.8, rx: 0.06, ry: 0.07, speedX: 0.15, speedY: 0.2, phase: 4.5, radius: 0.42, rgb: '11, 92, 255', alpha: 0.055 },
];

// Storyboard milestones (ms) matching user choreography:
// 0..2150    : Boy pushes Sabha logo from Left -> Right
// 2150..3350 : Reaches right side -> Logo snaps back to Left while splitting into pieces; Boy surprised (2150..2700)
// 3350..4650 : Pieces merge back into crisp Sabha logo on Left; Boy walks over (2700..4650) and attaches onto Login form
const T_PUSH_END = 2150;
const T_SURPRISE_END = 2700;
const T_SPLIT_PEAK = 3350;
const T_MERGE_END = 4550;
const T_ATTACH_COMPLETE = 4720;

function clamp01(val) {
  return Math.max(0, Math.min(1, val));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * 60fps responsive studio backdrop (#F8F7F4) coordinating the left-to-right push,
 * sudden rebound + piece explosion back left, smooth logo assembly on the left,
 * and boy attachment to the right-side transparent auth form.
 */
export function AuthAmbientCanvas({
  animateOnce = false,
  leftStageRef = null,
  cardRef = null,
  boyActorRef = null,
  onBoyPoseChange,
  onComplete,
}) {
  const canvasRef = useRef(null);
  const callbacksRef = useRef({ onBoyPoseChange, onComplete });
  callbacksRef.current = { onBoyPoseChange, onComplete };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') {
      return undefined;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return undefined;
    }

    const reducedMq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const fineMq = window.matchMedia?.('(hover: hover) and (pointer: fine)');

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    let rafId = null;
    let logoLoaded = false;
    let logoData = null;

    const pointer = {
      x: width * 0.5,
      y: height * 0.5,
      tx: width * 0.5,
      ty: height * 0.5,
      active: false,
    };

    const layoutMetrics = {
      isDesktopSplit: width >= 768,
      finalLogoCx: width * 0.28,
      finalLogoCy: height * 0.52,
      finalLogoSize: 300,
      pushStartCx: 140,
      pushEndCx: width * 0.45,
      pushCy: height * 0.54,
      pushLogoSize: 210,
      boyW: 82,
      boyH: 112,
      boyHandOffsetX: 64,
      boyPushTop: height * 0.54,
      attachLeft: width * 0.52,
      attachTop: height * 0.65,
      spreadMax: 240,
    };

    const computeMetrics = () => {
      const isDesktop = width >= 768;
      const lRect = leftStageRef?.current?.getBoundingClientRect?.();
      const cRect = cardRef?.current?.getBoundingClientRect?.();

      const stageRect =
        lRect && lRect.width > 40 && lRect.height > 40
          ? lRect
          : isDesktop
            ? {
                left: 32,
                top: 90,
                width: Math.max(240, width * 0.46),
                height: Math.max(300, height - 140),
              }
            : {
                left: 16,
                top: 76,
                width: width - 32,
                height: 144,
              };

      const formRect =
        cRect && cRect.width > 120 && cRect.height > 120
          ? cRect
          : {
              left: isDesktop ? width - Math.min(440, width * 0.44) - 32 : (width - Math.min(420, width - 28)) / 2,
              top: isDesktop ? (height - 420) / 2 : 240,
              bottom: isDesktop ? (height + 420) / 2 : 660,
              width: Math.min(420, width - 28),
              height: 420,
            };

      layoutMetrics.isDesktopSplit = isDesktop;

      if (isDesktop) {
        const logoSize = Math.min(340, stageRect.width * 0.72, Math.max(190, height * 0.52));
        const finalCx = stageRect.left + stageRect.width * 0.45;
        const finalCy = stageRect.top + stageRect.height * 0.52;
        const pushSize = Math.min(220, logoSize * 0.78);

        layoutMetrics.finalLogoSize = logoSize;
        layoutMetrics.finalLogoCx = finalCx;
        layoutMetrics.finalLogoCy = finalCy;
        layoutMetrics.pushLogoSize = pushSize;

        layoutMetrics.pushStartCx = Math.max(stageRect.left + pushSize * 0.52 + 44, 118);
        layoutMetrics.pushEndCx = Math.max(
          layoutMetrics.pushStartCx + 60,
          formRect.left - pushSize * 0.44 - 14
        );
        layoutMetrics.pushCy = Math.min(finalCy + 14, formRect.bottom - pushSize * 0.52);

        layoutMetrics.boyW = 82;
        layoutMetrics.boyH = 112;
        layoutMetrics.boyHandOffsetX = 64;
        layoutMetrics.boyPushTop = layoutMetrics.pushCy + pushSize * 0.42 - 104;

        // Matches desktop docked wrapper: -left-[72px] bottom-[16px] inside cardRef
        layoutMetrics.attachLeft = formRect.left - 72;
        layoutMetrics.attachTop = formRect.bottom - 128;
        layoutMetrics.spreadMax = Math.min(stageRect.width * 0.44, height * 0.36);
      } else {
        const logoSize = Math.min(132, Math.max(92, stageRect.height * 0.84));
        const finalCx = stageRect.left + stageRect.width * 0.34;
        const finalCy = stageRect.top + stageRect.height * 0.52;
        const pushSize = logoSize * 0.86;

        layoutMetrics.finalLogoSize = logoSize;
        layoutMetrics.finalLogoCx = finalCx;
        layoutMetrics.finalLogoCy = finalCy;
        layoutMetrics.pushLogoSize = pushSize;

        layoutMetrics.pushStartCx = stageRect.left + pushSize * 0.5 + 48;
        layoutMetrics.pushEndCx = Math.max(
          layoutMetrics.pushStartCx + 48,
          stageRect.left + stageRect.width - pushSize * 0.52 - 10
        );
        layoutMetrics.pushCy = finalCy + 4;

        layoutMetrics.boyW = 66;
        layoutMetrics.boyH = 90;
        layoutMetrics.boyHandOffsetX = 51;
        layoutMetrics.boyPushTop = layoutMetrics.pushCy + pushSize * 0.42 - 84;

        // Smooth transition toward top-left peeking anchor above card
        layoutMetrics.attachLeft = formRect.left + 16;
        layoutMetrics.attachTop = formRect.top - 52;
        layoutMetrics.spreadMax = Math.min(stageRect.width * 0.34, 120);
      }
    };

    const resize = () => {
      width = window.innerWidth || 1280;
      height = window.innerHeight || 720;
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      computeMetrics();
    };

    const drawBackdrop = (sec) => {
      ctx.fillStyle = '#F8F7F4';
      ctx.fillRect(0, 0, width, height);

      const baseDim = Math.max(width, height);
      for (let i = 0; i < AMBIENT_FIELDS.length; i += 1) {
        const f = AMBIENT_FIELDS[i];
        const x = (f.cx + Math.sin(sec * f.speedX + f.phase) * f.rx) * width;
        const y = (f.cy + Math.cos(sec * f.speedY + f.phase) * f.ry) * height;
        const r = baseDim * f.radius;

        const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, `rgba(${f.rgb}, ${f.alpha})`);
        grad.addColorStop(0.55, `rgba(${f.rgb}, ${f.alpha * 0.35})`);
        grad.addColorStop(1, `rgba(${f.rgb}, 0)`);

        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      if (fineMq?.matches && pointer.active && !reducedMq?.matches) {
        pointer.x += (pointer.tx - pointer.x) * 0.08;
        pointer.y += (pointer.ty - pointer.y) * 0.08;
        const spot = ctx.createRadialGradient(
          pointer.x,
          pointer.y,
          0,
          pointer.x,
          pointer.y,
          baseDim * 0.28
        );
        spot.addColorStop(0, 'rgba(255, 255, 255, 0.5)');
        spot.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = spot;
        ctx.fillRect(0, 0, width, height);
      }
    };

    const drawAssembledLogo = (cx, cy, size, rot = 0, alpha = 0.94) => {
      if (!logoLoaded || !logoData) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      if (Math.abs(rot) > 0.001) {
        ctx.rotate(rot);
      }
      ctx.drawImage(logoData.offscreen, -size / 2, -size / 2, size, size);
      ctx.restore();
    };

    const drawFloorDust = (x, y, progress) => {
      ctx.save();
      for (let i = 0; i < 3; i += 1) {
        const age = (progress * 4.5 + i * 0.33) % 1;
        const px = x - age * 28 - i * 5;
        const py = y - Math.sin(age * Math.PI) * 8;
        const radius = 3 + age * 6;
        ctx.globalAlpha = (1 - age) * 0.28;
        ctx.fillStyle = '#B8B4A8';
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawSteadyFrame = (sec = 0) => {
      computeMetrics();
      drawBackdrop(sec);
    };

    let lastPose = animateOnce && !reducedMq?.matches ? 'pushing' : 'attached';
    let finishedOnce = !animateOnce || Boolean(reducedMq?.matches);

    const setPose = (nextPose) => {
      if (lastPose !== nextPose) {
        lastPose = nextPose;
        callbacksRef.current.onBoyPoseChange?.(nextPose);
      }
    };

    const positionBoyActor = (left, top) => {
      const el = boyActorRef?.current;
      if (el) {
        el.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
      }
    };

    const drawChoreographyFrame = (elapsedMs) => {
      computeMetrics();
      const sec = elapsedMs / 1000;
      drawBackdrop(sec);

      const {
        finalLogoCx,
        finalLogoCy,
        finalLogoSize,
        pushStartCx,
        pushEndCx,
        pushCy,
        pushLogoSize,
        boyHandOffsetX,
        boyH,
        boyPushTop,
        attachLeft,
        attachTop,
        spreadMax,
      } = layoutMetrics;

      // 1. Update Boy position & pose seamlessly across choreography
      const pushDoneP = easeInOutCubic(clamp01(elapsedMs / T_PUSH_END));
      const logoPushCx = lerp(pushStartCx, pushEndCx, pushDoneP);
      const boyEndPushLeft = pushEndCx - pushLogoSize * 0.42 - boyHandOffsetX;

      if (elapsedMs < T_PUSH_END) {
        setPose('pushing');
        const boyLeft = logoPushCx - pushLogoSize * 0.42 - boyHandOffsetX;
        const bob = Math.abs(Math.sin(elapsedMs * 0.011)) * 2.5;
        positionBoyActor(boyLeft, boyPushTop - bob);
        drawFloorDust(boyLeft + 18, boyPushTop + boyH - 6, pushDoneP);
      } else if (elapsedMs < T_SURPRISE_END) {
        setPose('surprised');
        const recoilP = Math.sin(clamp01((elapsedMs - T_PUSH_END) / (T_SURPRISE_END - T_PUSH_END)) * Math.PI);
        positionBoyActor(boyEndPushLeft - recoilP * 6, boyPushTop - recoilP * 4);
      } else if (elapsedMs < T_ATTACH_COMPLETE) {
        setPose('walking');
        const walkP = easeInOutCubic(
          clamp01((elapsedMs - T_SURPRISE_END) / (T_ATTACH_COMPLETE - T_SURPRISE_END))
        );
        const bx = lerp(boyEndPushLeft, attachLeft, walkP);
        const by = lerp(boyPushTop, attachTop, walkP);
        const hop = Math.abs(Math.sin(walkP * Math.PI * 3)) * 5;
        positionBoyActor(bx, by - hop);
      }

      // 2. Render Sabha Logo choreography:
      //    Beat 1 (0..2150ms)   : Solid logo slides smoothly left -> right as boy pushes it
      //    Beat 2 (2150..3350ms): Rebounds suddenly toward left while splitting into rotating mosaic pieces
      //    Beat 3 (3350..4550ms): Pieces swirl and arc seamlessly into final assembled left-stage Sabha logo
      if (elapsedMs < T_PUSH_END || !logoLoaded || !logoData) {
        const pushTilt = Math.sin(pushDoneP * Math.PI * 5) * 0.025 + 0.04 * (1 - clamp01((pushDoneP - 0.88) / 0.12));
        drawAssembledLogo(logoPushCx, pushCy, pushLogoSize, pushTilt, 0.96);
        return;
      }

      if (elapsedMs >= T_MERGE_END) {
        drawAssembledLogo(finalLogoCx, finalLogoCy, finalLogoSize, 0, 0.95);
        return;
      }

      const isSplitting = elapsedMs < T_SPLIT_PEAK;
      const splitP = easeOutCubic(
        clamp01((elapsedMs - T_PUSH_END) / (T_SPLIT_PEAK - T_PUSH_END))
      );
      const mergeP = isSplitting
        ? 0
        : clamp01((elapsedMs - T_SPLIT_PEAK) / (T_MERGE_END - T_SPLIT_PEAK));

      // Rapidly snap orbital origin leftward from pushEndCx back toward left stage center
      const springBackP = easeOutCubic(
        clamp01((elapsedMs - T_PUSH_END) / 900)
      );
      const activeClusterCx = lerp(pushEndCx, finalLogoCx, springBackP);
      const activeClusterCy = lerp(pushCy, finalLogoCy, springBackP);
      const activeSize = lerp(pushLogoSize, finalLogoSize, springBackP);

      ctx.save();
      ctx.globalAlpha = 0.95;

      for (let i = 0; i < logoData.pieces.length; i += 1) {
        const piece = logoData.pieces[i];
        const startX = pushEndCx + piece.relX * pushLogoSize;
        const startY = pushCy + piece.relY * pushLogoSize;
        const destX = finalLogoCx + piece.relX * finalLogoSize;
        const destY = finalLogoCy + piece.relY * finalLogoSize;

        const swirlDrift = (1 - mergeP) * 0.25 * splitP;
        const angleNow = piece.scatterAngle + swirlDrift;
        const scatterX = activeClusterCx + Math.cos(angleNow) * piece.scatterDist * spreadMax;
        const scatterY = activeClusterCy + Math.sin(angleNow) * piece.scatterDist * spreadMax;

        let px;
        let py;
        let rot = 0;
        let pieceScaleX = 1;
        let pieceScaleY = 1;
        let drawSize = activeSize;

        if (isSplitting) {
          px = lerp(startX, scatterX, splitP);
          py = lerp(startY, scatterY, splitP);
          rot = piece.spinStart * splitP;
          const airScale = 1 + 0.26 * splitP;
          pieceScaleX = airScale * (0.6 + 0.4 * Math.abs(Math.cos(splitP * piece.tiltFreq)));
          pieceScaleY = airScale * (0.94 + 0.14 * Math.sin(splitP * Math.PI));
        } else {
          const denom = Math.max(0.25, 1 - piece.reassembleDelay);
          const localRaw = clamp01((mergeP - piece.reassembleDelay) / denom);
          const snap = easeOutBackSoft(localRaw);

          const arcFactor = Math.sin(localRaw * Math.PI) * 24 * (piece.dotIdx % 2 === 0 ? 1 : -1);
          const dx = destX - scatterX;
          const dy = destY - scatterY;
          const len = Math.max(1, Math.hypot(dx, dy));
          const perpX = -dy / len;
          const perpY = dx / len;

          px = scatterX + dx * snap + perpX * arcFactor;
          py = scatterY + dy * snap + perpY * arcFactor;

          const settleClean = easeInOutCubic(localRaw);
          rot = piece.spinStart * (1 - settleClean);
          const popSettle = 1 + 0.26 * (1 - settleClean);
          pieceScaleX = popSettle * (0.6 + 0.4 * settleClean);
          pieceScaleY = popSettle * (0.94 + 0.06 * settleClean);
          drawSize = finalLogoSize;
        }

        const seamPad = !isSplitting ? 0.55 : 0;
        const drawW = piece.wNorm * drawSize * pieceScaleX + seamPad;
        const drawH = piece.hNorm * drawSize * pieceScaleY + seamPad;

        ctx.save();
        ctx.translate(px, py);
        if (Math.abs(rot) > 0.002) {
          ctx.rotate(rot);
        }
        ctx.drawImage(
          logoData.offscreen,
          piece.sx,
          piece.sy,
          piece.tileW,
          piece.tileH,
          -drawW / 2,
          -drawH / 2,
          drawW,
          drawH
        );
        ctx.restore();
      }

      ctx.restore();
    };

    const logoImg = new Image();
    logoImg.src = '/images/sabha-logo-intro.png';
    logoImg.onload = () => {
      logoData = buildSabhaLogoPieces(logoImg, 30);
      logoLoaded = true;
      if (finishedOnce) {
        drawSteadyFrame(0);
      }
    };

    resize();

    if (finishedOnce) {
      setPose('attached');
      callbacksRef.current.onComplete?.();
      drawSteadyFrame(0);
    }

    let elapsedAccumMs = 0;
    let lastPerfMs = performance.now();

    const finishEarly = () => {
      if (finishedOnce) return;
      finishedOnce = true;
      setPose('attached');
      callbacksRef.current.onComplete?.();
      drawSteadyFrame(0);
    };

    const onKeyDown = (e) => {
      if (!finishedOnce && (e.key === 'Escape' || e.key === 'Tab')) {
        finishEarly();
      }
    };

    const tick = (now) => {
      if (document.hidden) {
        rafId = null;
        return;
      }

      const delta = Math.min(64, Math.max(0, now - lastPerfMs));
      lastPerfMs = now;
      elapsedAccumMs += delta;

      if (!finishedOnce) {
        if (elapsedAccumMs >= T_ATTACH_COMPLETE) {
          finishedOnce = true;
          setPose('attached');
          callbacksRef.current.onComplete?.();
          drawSteadyFrame(elapsedAccumMs / 1000);
        } else {
          drawChoreographyFrame(elapsedAccumMs);
        }
        rafId = window.requestAnimationFrame(tick);
      } else {
        drawSteadyFrame(elapsedAccumMs / 1000);
        const pointerSettled =
          Math.abs(pointer.tx - pointer.x) < 0.4 && Math.abs(pointer.ty - pointer.y) < 0.4;
        if (fineMq?.matches && pointer.active && !pointerSettled && !reducedMq?.matches) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          rafId = null;
        }
      }
    };

    const onMouseMove = (e) => {
      pointer.tx = e.clientX;
      pointer.ty = e.clientY;
      pointer.active = true;
      if (finishedOnce && !document.hidden && !reducedMq?.matches && rafId === null) {
        lastPerfMs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (finishedOnce) {
        drawSteadyFrame(0);
      } else if (rafId === null) {
        lastPerfMs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onMotionChange = () => {
      if (reducedMq?.matches) {
        finishEarly();
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      }
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', onVisibility);
    reducedMq?.addEventListener?.('change', onMotionChange);

    if (!finishedOnce) {
      lastPerfMs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMq?.removeEventListener?.('change', onMotionChange);
    };
  }, [animateOnce, leftStageRef, cardRef, boyActorRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 h-full w-full"
    />
  );
}
