import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { SideRays } from '../components/backgrounds/SideRays';
import '../styles/sabha-intro.css';
import {
  SABHA_DOT_PALETTE as HERO_DOTS,
  buildSabhaLogoPieces as buildLogoPieces,
  easeInOutCubic,
  easeOutBackSoft,
  easeOutCubic,
} from '../utils/logoMosaic';

const INTRO_SEEN_KEY = 'sabha_intro_seen';

/**
 * Intro choreography timeline (starts as soon as top-right SideRays reach the center):
 * 0    - 560  : 4 glossy Sabha-colored bubbles pop & whirl inward in the center
 * 560  - 1620 : Bubbles splash outward into colored droplets + ~320 Sabha logo pieces
 * 1620 - 3400 : All pieces swirl smoothly back and snap together to create the Sabha logo
 * 3400 - 4650 : Crisp seamless logo reveal + specular gleam
 * 4650 - 5150 : Smooth studio dissolve into /login
 */
const TIMELINE_MS = {
  splashStart: 560,
  reassembleStart: 1620,
  lockInComplete: 3400,
  dissolveStart: 4650,
  navigateToLogin: 5150,
};

const SPLASH_DROPLETS = Array.from({ length: 36 }, (_, idx) => {
  const hashA = Math.sin((idx + 1) * 19.37) * 43758.5453;
  const randA = hashA - Math.floor(hashA);
  const hashB = Math.sin((idx + 5) * 41.73) * 24634.6345;
  const randB = hashB - Math.floor(hashB);
  const baseAngle = (idx / 36) * Math.PI * 2;
  return {
    dotIdx: idx % HERO_DOTS.length,
    angle: baseAngle + (randA - 0.5) * 0.34,
    dist: 0.24 + randB * 0.58,
    radius: 3.5 + randA * 7.5,
    curve: (idx % 2 === 0 ? 1 : -1) * (10 + randB * 22),
    delay: randA * 0.1,
  };
});

function drawGlossyBubble(ctx, x, y, radius, color, alpha = 1) {
  if (radius <= 0.4 || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  const gloss = ctx.createRadialGradient(
    x - radius * 0.32,
    y - radius * 0.34,
    radius * 0.08,
    x,
    y,
    radius
  );
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.58)');
  gloss.addColorStop(0.42, 'rgba(255, 255, 255, 0.14)');
  gloss.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
  ctx.fillStyle = gloss;
  ctx.fill();

  ctx.lineWidth = Math.max(0.8, radius * 0.08);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.stroke();
  ctx.restore();
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
  );
}

export function SabhaIntroPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const canvasRef = useRef(null);
  const logoDataRef = useRef(null);
  const completedRef = useRef(false);

  const [reducedMotion] = useState(prefersReducedMotion);
  const [introActive, setIntroActive] = useState(reducedMotion);
  const [showSharpLockup, setShowSharpLockup] = useState(false);
  const [dissolveToLogin, setDissolveToLogin] = useState(false);

  const targetDestination = location.state?.redirectTo || '/login';

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    try {
      sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    } catch {
      // Ignore storage access restriction.
    }
    navigate(targetDestination, {
      replace: true,
      state: { fromIntro: true },
    });
  }, [navigate, targetDestination]);

  const handleRaysReachCenter = useCallback(() => {
    setIntroActive(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') finishIntro();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finishIntro]);

  // Preload & slice the Sabha logo immediately while the top-right rays sweep toward the center.
  useEffect(() => {
    let active = true;
    const logoImg = new Image();
    logoImg.src = '/images/sabha-logo-intro.png';
    logoImg.onload = () => {
      if (active) {
        logoDataRef.current = buildLogoPieces(logoImg);
      }
    };
    return () => {
      active = false;
    };
  }, []);

  // Safety fallback so a background-throttled tab never stalls waiting for the ray callback.
  useEffect(() => {
    if (introActive) return undefined;
    const fallbackTimer = window.setTimeout(() => {
      setIntroActive(true);
    }, 2200);
    return () => window.clearTimeout(fallbackTimer);
  }, [introActive]);

  useEffect(() => {
    if (!introActive) return undefined;

    if (reducedMotion) {
      setShowSharpLockup(true);
      const timer = setTimeout(finishIntro, 1500);
      return () => clearTimeout(timer);
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    let rafId = 0;

    const handleResize = () => {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    const startTime = performance.now();
    let lockShown = false;
    let dissolveShown = false;

    const getBubbleOrigin = (dotIndex, elapsed, w, h, dotRadius, spacing) => {
      const cx = w / 2;
      const cy = h / 2;
      if (elapsed < 300) {
        const baseOffset = (dotIndex - 1.5) * spacing;
        const enterP = easeOutBackSoft(Math.min(1, elapsed / 280));
        const bouncePhase = Math.max(0, elapsed / 300);
        const bounceY = Math.sin(bouncePhase * Math.PI) * dotRadius * 1.15;
        return {
          x: cx + baseOffset * enterP,
          y: cy - bounceY,
          scale: enterP,
        };
      }
      const whirlP = easeInOutCubic((elapsed - 300) / (TIMELINE_MS.splashStart - 300));
      const baseAngle = (dotIndex / HERO_DOTS.length) * Math.PI * 2;
      const spinAngle = baseAngle + whirlP * Math.PI * 1.75;
      const ringRadius = spacing * 0.85 * (1 - whirlP * 0.72);
      return {
        x: cx + Math.cos(spinAngle) * ringRadius,
        y: cy + Math.sin(spinAngle) * ringRadius,
        scale: 1 + whirlP * 0.14,
      };
    };

    const tick = (now) => {
      const elapsed = now - startTime;

      if (elapsed >= TIMELINE_MS.lockInComplete && !lockShown) {
        lockShown = true;
        setShowSharpLockup(true);
      }
      if (elapsed >= TIMELINE_MS.dissolveStart && !dissolveShown) {
        dissolveShown = true;
        setDissolveToLogin(true);
      }
      if (elapsed >= TIMELINE_MS.navigateToLogin) {
        finishIntro();
        return;
      }

      if (ctx) {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const logoBoxSize = Math.min(340, Math.min(w, h) * 0.56);
        const dotRadius = Math.max(11, Math.min(16, logoBoxSize * 0.048));
        const dotSpacing = dotRadius * 2.9;
        const cx = w / 2;
        const cy = h / 2;
        const logoData = logoDataRef.current;

        ctx.clearRect(0, 0, w, h);

        if (elapsed < TIMELINE_MS.splashStart || !logoData || logoData.pieces.length === 0) {
          for (let i = 0; i < HERO_DOTS.length; i++) {
            const pos = getBubbleOrigin(
              i,
              Math.min(elapsed, TIMELINE_MS.splashStart),
              w,
              h,
              dotRadius,
              dotSpacing
            );
            if (pos.scale <= 0.02) continue;
            drawGlossyBubble(ctx, pos.x, pos.y, dotRadius * pos.scale, HERO_DOTS[i].color, 1);
          }
        } else {
          const splashSpan = TIMELINE_MS.reassembleStart - TIMELINE_MS.splashStart;
          const reassembleSpan = TIMELINE_MS.lockInComplete - TIMELINE_MS.reassembleStart;

          const splashP = easeOutCubic((elapsed - TIMELINE_MS.splashStart) / splashSpan);
          const overallReassemble = Math.max(
            0,
            Math.min(1, (elapsed - TIMELINE_MS.reassembleStart) / reassembleSpan)
          );

          const lockFadeOut =
            elapsed > TIMELINE_MS.lockInComplete
              ? Math.max(0, 1 - (elapsed - TIMELINE_MS.lockInComplete) / 260)
              : 1;

          const spreadMax = Math.min(w, h) * 0.45;

          // Glossy bubble splash droplets radiating outward at splash onset, fading cleanly as the logo forms.
          const dropletFadeWindow = 1 - Math.max(0, Math.min(1, (elapsed - TIMELINE_MS.reassembleStart) / 620));
          if (dropletFadeWindow > 0.01) {
            const dropletLife = Math.min(1, (elapsed - TIMELINE_MS.splashStart) / (splashSpan + 620));
            for (const drop of SPLASH_DROPLETS) {
              const localP = Math.max(0, Math.min(1, (dropletLife - drop.delay) / (1 - drop.delay)));
              if (localP <= 0) continue;
              const travel = easeOutCubic(localP) * drop.dist * spreadMax;
              const px = cx + Math.cos(drop.angle) * travel;
              const py = cy + Math.sin(drop.angle) * travel + Math.sin(localP * Math.PI) * drop.curve;
              const sizeCurve = Math.sin(Math.min(1, localP * 1.15) * Math.PI);
              const r = drop.radius * (0.45 + 0.85 * sizeCurve);
              const alpha = dropletFadeWindow * (1 - localP * 0.35) * 0.9;
              drawGlossyBubble(ctx, px, py, r, HERO_DOTS[drop.dotIdx].color, alpha);
            }
          }

          if (lockFadeOut > 0.01) {
            ctx.save();
            ctx.globalAlpha = lockFadeOut;

            const dotOrigins = HERO_DOTS.map((_, i) =>
              getBubbleOrigin(i, TIMELINE_MS.splashStart, w, h, dotRadius, dotSpacing)
            );

            for (const piece of logoData.pieces) {
              const origin = dotOrigins[piece.dotIdx];
              const destX = cx + piece.relX * logoBoxSize;
              const destY = cy + piece.relY * logoBoxSize;
              const destW = piece.wNorm * logoBoxSize;
              const destH = piece.hNorm * logoBoxSize;

              const driftSwirl = (1 - overallReassemble) * 0.32 * splashP;
              const angleNow = piece.scatterAngle + driftSwirl;
              const scatterX = cx + Math.cos(angleNow) * piece.scatterDist * spreadMax;
              const scatterY = cy + Math.sin(angleNow) * piece.scatterDist * spreadMax;

              let px;
              let py;
              let rot = 0;
              let pieceScaleX = 1;
              let pieceScaleY = 1;

              if (elapsed < TIMELINE_MS.reassembleStart) {
                const fly = splashP;
                px = origin.x + (scatterX - origin.x) * fly;
                py = origin.y + (scatterY - origin.y) * fly;
                rot = piece.spinStart * fly;
                const popAir = 1 + 0.24 * fly;
                pieceScaleX = popAir * (0.58 + 0.42 * Math.abs(Math.cos(fly * piece.tiltFreq)));
                pieceScaleY = popAir * (0.9 + 0.2 * Math.sin(fly * Math.PI));
              } else {
                const denom = Math.max(0.25, 1 - piece.reassembleDelay);
                const localRaw = Math.max(
                  0,
                  Math.min(1, (overallReassemble - piece.reassembleDelay) / denom)
                );
                const snap = easeOutBackSoft(localRaw);

                const arcFactor = Math.sin(localRaw * Math.PI) * 28 * (piece.dotIdx % 2 === 0 ? 1 : -1);
                const dx = destX - scatterX;
                const dy = destY - scatterY;
                const len = Math.max(1, Math.hypot(dx, dy));
                const perpX = -dy / len;
                const perpY = dx / len;

                px = scatterX + dx * snap + perpX * arcFactor;
                py = scatterY + dy * snap + perpY * arcFactor;

                const settleClean = easeInOutCubic(localRaw);
                rot = piece.spinStart * (1 - settleClean);
                const popSettle = 1 + 0.22 * (1 - settleClean);
                pieceScaleX = popSettle * (0.72 + 0.28 * settleClean);
                pieceScaleY = popSettle;
              }

              const seamPad = elapsed >= TIMELINE_MS.reassembleStart ? 0.55 : 0;
              const drawW = destW * pieceScaleX + seamPad;
              const drawH = destH * pieceScaleY + seamPad;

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
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    };
  }, [introActive, reducedMotion, finishIntro]);

  return (
    <main
      aria-label="Sabha Logo Assembly Animation"
      className="sabha-ray-intro-stage relative flex min-h-[100dvh] w-full items-center justify-center overflow-hidden select-none"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <SideRays
          origin="top-right"
          tilt={-5}
          rayColor1="#FFC46B"
          rayColor2="#96C8FF"
          blend={0.52}
          speed={2.2}
          intensity={2.05}
          spread={2.05}
          density={5.5}
          sharpness={0.55}
          falloff={1.35}
          glow={1.15}
          centerReachThreshold={0.78}
          dust={0.35}
          followMouse
          mouseInfluence={0.45}
          intro={!reducedMotion}
          introDuration={1.8}
          introEasing="sine"
          onCenterReach={handleRaysReachCenter}
        />
      </div>

      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
      />

      {showSharpLockup && (
        <div className="sabha-google-lockup-final relative z-10 flex items-center justify-center">
          <div
            className="relative"
            style={{
              width: 'min(340px, 56vmin)',
              height: 'min(340px, 56vmin)',
            }}
          >
            <img
              src="/images/sabha-logo-intro.png"
              alt="Sabha"
              width={340}
              height={340}
              className="sabha-logo-ray-contrast h-full w-full object-contain"
            />
            <div
              aria-hidden="true"
              className="sabha-google-sheen pointer-events-none absolute inset-0 overflow-hidden"
            />
          </div>
        </div>
      )}

      {dissolveToLogin && (
        <div
          aria-hidden="true"
          className="sabha-login-dissolve-light pointer-events-none absolute inset-0 z-20"
        />
      )}

      <div className="absolute bottom-6 right-6 z-30 sm:bottom-8 sm:right-10">
        <button
          type="button"
          onClick={finishIntro}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-white/25 bg-white/90 px-4 py-2 text-xs font-semibold tracking-wide text-[#15202E] shadow-lg backdrop-blur-md transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5CFF]"
        >
          <span>Skip Intro</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </main>
  );
}
