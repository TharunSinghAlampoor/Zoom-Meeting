import { useCallback, useEffect, useRef, useState } from 'react';

const INK = '#15202E';
const SKIN = '#F4B88F';
const SKIN_SHADOW = '#DE966E';
const HAIR = '#1E2B3A';
const SHIRT = '#D85A43';
const SHIRT_SHADE = '#BE4833';
const GOLD = '#D9B15F';
const PANTS = '#3B526B';
const PANTS_SHADE = '#2A3C50';
const SAGE = '#7FA697';
const SAGE_DARK = '#5C8274';
const DESK_TOP = '#EAE2D3';
const DESK_EDGE = '#D8CEBC';
const BLUE = '#0B5CFF';

// Geometry constants for 2-bone IK right pulling arm (coordinate space: 560x430)
const SHOULDER = { x: 180, y: 182 };
const UPPER_ARM = 50;
const FOREARM = 50;
const THREAD_X = 256;
const RING_REST_Y = 134;
const RING_PULL_DEPTH = 52;
const HAND_REST = { x: 248, y: 245 };

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutBackSoft(t) {
  const c1 = 1.35;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function solveArmIK(handX, handY) {
  const dx = handX - SHOULDER.x;
  const dy = handY - SHOULDER.y;
  const maxReach = UPPER_ARM + FOREARM - 1.5;
  const minReach = Math.abs(UPPER_ARM - FOREARM) + 6;
  const rawDist = Math.hypot(dx, dy);
  const dist = clamp(rawDist, minReach, maxReach);
  const ux = rawDist > 0.001 ? dx / rawDist : 1;
  const uy = rawDist > 0.001 ? dy / rawDist : 0;

  const clampedHandX = SHOULDER.x + ux * dist;
  const clampedHandY = SHOULDER.y + uy * dist;

  const a = (UPPER_ARM * UPPER_ARM - FOREARM * FOREARM + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, UPPER_ARM * UPPER_ARM - a * a));
  const midX = SHOULDER.x + ux * a;
  const midY = SHOULDER.y + uy * a;

  // Outward normal keeping elbow naturally downward/back when facing right (ux >= 0)
  const elbowX = midX - uy * h;
  const elbowY = midY + ux * h;

  return {
    elbowX: Math.round(elbowX * 10) / 10,
    elbowY: Math.round(elbowY * 10) / 10,
    handX: Math.round(clampedHandX * 10) / 10,
    handY: Math.round(clampedHandY * 10) / 10,
  };
}

/**
 * Interactive vector stage showing a boy sitting in front of his computer system
 * (monitor displaying Sabha, keyboard, mouse) and pulling a hanging studio thread
 * to bring down/reveal the Login or Register form.
 */
export function BoyAtSystemScene({
  playTrigger = 0,
  initialAnimated = true,
  onPullTriggered,
  onSequenceComplete,
  className = '',
}) {
  const callbacksRef = useRef({ onPullTriggered, onSequenceComplete });
  callbacksRef.current = { onPullTriggered, onSequenceComplete };

  const [isSettled, setIsSettled] = useState(() => !initialAnimated);
  const [pullSpark, setPullSpark] = useState(false);
  const [internalTrigger, setInternalTrigger] = useState(0);

  const armStateRef = useRef(solveArmIK(HAND_REST.x, HAND_REST.y));
  const [animState, setAnimState] = useState(() => ({
    cordDrop: 0,
    hand: armStateRef.current,
    headTilt: 0,
    gripRing: false,
    signalActive: false,
  }));

  const runPullTimeline = useCallback(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    if (reduced) {
      setIsSettled(true);
      setPullSpark(false);
      setAnimState({
        cordDrop: 0,
        hand: solveArmIK(HAND_REST.x, HAND_REST.y),
        headTilt: 0,
        gripRing: false,
        signalActive: false,
      });
      callbacksRef.current.onPullTriggered?.();
      callbacksRef.current.onSequenceComplete?.();
      return () => {};
    }

    let rafId = 0;
    let startedAt = null;
    let triggered = false;
    let completed = false;

    setIsSettled(false);
    setPullSpark(false);

    // Choreography beats (total ~1040ms so Sign in / Create account click transitions feel snappy):
    // 0..260ms   : Boy glances up and reaches hand from keyboard to the hanging ring
    // 260..610ms : Grips ring and pulls thread smoothly downward -> sparks & reveals form!
    // 610..1040ms: Cord springs back to rest while boy settles hand back to system
    const T_REACH_END = 260;
    const T_TUG_TRIGGER = 420;
    const T_PULL_PEAK = 520;
    const T_RELEASE_START = 610;
    const T_DONE = 1040;

    const tick = (now) => {
      if (startedAt === null) startedAt = now;
      const elapsed = now - startedAt;

      let cordDrop = 0;
      let targetX = HAND_REST.x;
      let targetY = HAND_REST.y;
      let headTilt = 0;
      let gripRing = false;
      let signalActive = false;

      if (elapsed < T_REACH_END) {
        const p = easeInOutCubic(clamp(elapsed / T_REACH_END, 0, 1));
        targetX = HAND_REST.x + (THREAD_X - HAND_REST.x) * p;
        // Arc slightly forward while lifting to meet the pull ring cleanly
        targetY = HAND_REST.y + (RING_REST_Y - HAND_REST.y) * p - Math.sin(p * Math.PI) * 8;
        headTilt = -12 * easeOutCubic(p);
        gripRing = p > 0.85;
      } else if (elapsed < T_RELEASE_START) {
        gripRing = true;
        signalActive = elapsed >= T_TUG_TRIGGER - 60;
        headTilt = -12 + 5 * clamp((elapsed - T_REACH_END) / 300, 0, 1);

        if (elapsed <= T_PULL_PEAK) {
          const p = easeInOutCubic(
            clamp((elapsed - T_REACH_END) / (T_PULL_PEAK - T_REACH_END), 0, 1)
          );
          cordDrop = RING_PULL_DEPTH * p;
        } else {
          // Tiny tactile hold right at bottom before release
          const holdP = clamp((elapsed - T_PULL_PEAK) / (T_RELEASE_START - T_PULL_PEAK), 0, 1);
          cordDrop = RING_PULL_DEPTH * (1 - 0.08 * holdP);
        }

        targetX = THREAD_X;
        targetY = RING_REST_Y + cordDrop;

        if (!triggered && elapsed >= T_TUG_TRIGGER) {
          triggered = true;
          setPullSpark(true);
          callbacksRef.current.onPullTriggered?.();
        }
      } else if (elapsed < T_DONE) {
        const p = clamp((elapsed - T_RELEASE_START) / (T_DONE - T_RELEASE_START), 0, 1);
        const cordSpring = 1 - easeOutBackSoft(clamp(p * 1.4, 0, 1));
        cordDrop = Math.max(-4, (RING_PULL_DEPTH * 0.92) * cordSpring);

        const returnP = easeInOutCubic(p);
        const startHandY = RING_REST_Y + RING_PULL_DEPTH * 0.92;
        targetX = THREAD_X + (HAND_REST.x - THREAD_X) * returnP;
        targetY = startHandY + (HAND_REST.y - startHandY) * returnP;
        headTilt = -7 * (1 - returnP);
        signalActive = p < 0.65;
      } else {
        setIsSettled(true);
        setPullSpark(false);
        setAnimState({
          cordDrop: 0,
          hand: solveArmIK(HAND_REST.x, HAND_REST.y),
          headTilt: 0,
          gripRing: false,
          signalActive: false,
        });
        if (!completed) {
          completed = true;
          callbacksRef.current.onSequenceComplete?.();
        }
        return;
      }

      setAnimState({
        cordDrop: Math.round(cordDrop * 10) / 10,
        hand: solveArmIK(targetX, targetY),
        headTilt: Math.round(headTilt * 10) / 10,
        gripRing,
        signalActive,
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const activePlayCount = playTrigger + internalTrigger;
    if (!initialAnimated && activePlayCount === 0) {
      setIsSettled(true);
      setAnimState({
        cordDrop: 0,
        hand: solveArmIK(HAND_REST.x, HAND_REST.y),
        headTilt: 0,
        gripRing: false,
        signalActive: false,
      });
      return undefined;
    }

    const cancel = runPullTimeline();
    return cancel;
  }, [initialAnimated, playTrigger, internalTrigger, runPullTimeline]);

  const handleManualPull = useCallback(() => {
    setInternalTrigger((n) => n + 1);
  }, []);

  const { cordDrop, hand, headTilt, gripRing, signalActive } = animState;

  return (
    <div className={`relative flex h-full w-full items-center justify-center select-none ${className}`}>
      <svg
        viewBox="0 0 560 410"
        className="h-full w-full max-w-[540px] overflow-visible"
        role="img"
        aria-label="Illustration of a boy seated at his computer desk pulling a hanging thread to reveal the Sabha sign-in form"
      >
        <defs>
          {/* Clip cord tightly right below top pulley anchor so pulling feeds clean vertical thread */}
          <clipPath id="sabhaCordClip">
            <rect x="220" y="22" width="76" height="260" />
          </clipPath>

          {/* Screen soft sheen clip */}
          <clipPath id="sabhaMonitorScreenClip">
            <rect x="313" y="135" width="124" height="84" rx="7" />
          </clipPath>

          <linearGradient id="sabhaDeskGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={DESK_TOP} />
            <stop offset="100%" stopColor={DESK_EDGE} />
          </linearGradient>

          <linearGradient id="sabhaScreenGlow" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#F1F5FA" />
          </linearGradient>
        </defs>

        {/* Ground Shadow Ellipse under Chair & Desk */}
        <ellipse
          cx="285"
          cy="374"
          rx="208"
          ry="16"
          fill="#E3DED2"
          opacity="0.72"
        />

        {/* Subtle Wall Acoustic Panel / Desk Backdrop Accent */}
        <rect
          x="294"
          y="72"
          width="174"
          height="136"
          rx="20"
          fill="#EFECE3"
          opacity="0.65"
        />

        {/* Top Overhead Pulley Track + Horizontal Trigger Wire toward Form Card */}
        <g>
          {/* Dotted link wire extending rightward toward the Login/Register card */}
          <line
            x1="256"
            y1="22"
            x2="554"
            y2="22"
            stroke="#CBD5E1"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray="6 7"
          />
          {signalActive && (
            <line
              x1="256"
              y1="22"
              x2="554"
              y2="22"
              stroke={BLUE}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray="16 140"
              className="za-wire-signal"
            />
          )}

          {/* Small decorative ceiling bracket & pulley wheel */}
          <rect
            x="240"
            y="8"
            width="32"
            height="14"
            rx="6"
            fill={INK}
          />
          <circle
            cx={THREAD_X}
            cy="22"
            r="8.5"
            fill="#F8F7F4"
            stroke={INK}
            strokeWidth="2.8"
          />
          <circle cx={THREAD_X} cy="22" r="3" fill={BLUE} />

          {/* Pulley snap ripple when tugged */}
          {pullSpark && (
            <circle
              cx={THREAD_X}
              cy="22"
              r="14"
              fill="none"
              stroke={BLUE}
              strokeWidth="2.4"
              className="za-pulley-pulse"
            />
          )}
        </g>

        {/* Hanging Pull Thread + Brass Ring Handle (clips at anchor y=22 and translates downward when pulled) */}
        <g clipPath="url(#sabhaCordClip)">
          <g
            className={isSettled ? 'za-cord-sway' : undefined}
            style={{
              transformBox: 'view-box',
              transformOrigin: `${THREAD_X}px 22px`,
            }}
          >
            <g style={{ transform: `translate3d(0, ${cordDrop}px, 0)` }}>
            {/* Long upper thread reserve */}
            <line
              x1={THREAD_X}
              y1="-70"
              x2={THREAD_X}
              y2={RING_REST_Y - 11}
              stroke={INK}
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <line
              x1={THREAD_X + 1.4}
              y1="-70"
              x2={THREAD_X + 1.4}
              y2={RING_REST_Y - 11}
              stroke={GOLD}
              strokeWidth="1"
              opacity="0.7"
            />

            {/* Pull Ring Eyelet */}
            <circle
              cx={THREAD_X}
              cy={RING_REST_Y}
              r="11"
              fill="#F8F7F4"
              stroke={INK}
              strokeWidth="3"
            />
            <circle
              cx={THREAD_X}
              cy={RING_REST_Y}
              r="5"
              fill="none"
              stroke={gripRing ? BLUE : GOLD}
              strokeWidth="2.4"
            />

            {/* Compact Blue & Brass Tassel Handle below ring */}
            <rect
              x={THREAD_X - 7}
              y={RING_REST_Y + 11}
              width="14"
              height="18"
              rx="7"
              fill={gripRing ? BLUE : SHIRT}
              stroke={INK}
              strokeWidth="2.5"
            />
            <line
              x1={THREAD_X - 2.5}
              y1={RING_REST_Y + 16}
              x2={THREAD_X - 2.5}
              y2={RING_REST_Y + 23}
              stroke="#FFFFFF"
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.75"
            />

            {/* Tug Spark Rays around handle when pulled */}
            {pullSpark && (
              <g stroke={BLUE} strokeWidth="2.2" strokeLinecap="round">
                <line x1={THREAD_X - 22} y1={RING_REST_Y + 2} x2={THREAD_X - 15} y2={RING_REST_Y + 5} />
                <line x1={THREAD_X + 22} y1={RING_REST_Y + 2} x2={THREAD_X + 15} y2={RING_REST_Y + 5} />
                <line x1={THREAD_X - 18} y1={RING_REST_Y + 26} x2={THREAD_X - 12} y2={RING_REST_Y + 22} />
                <line x1={THREAD_X + 18} y1={RING_REST_Y + 26} x2={THREAD_X + 12} y2={RING_REST_Y + 22} />
              </g>
            )}
            </g>
          </g>
        </g>

        {/* ================= DESK & SYSTEM (Monitor, Keyboard, Mouse, Plant) ================= */}
        <g>
          {/* Desk Legs */}
          <path
            d="M196 276 L186 372 M434 276 L444 372"
            stroke={INK}
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <line
            x1="193"
            y1="336"
            x2="438"
            y2="336"
            stroke="#D6CFC0"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Small Potted Succulent on Far Right Edge of Desk */}
          <g transform="translate(454, 224)">
            <ellipse cx="14" cy="14" rx="7" ry="12" fill={SAGE} stroke={INK} strokeWidth="2.2" transform="rotate(-16 14 14)" />
            <ellipse cx="22" cy="12" rx="6.5" ry="11" fill="#8FB8A8" stroke={INK} strokeWidth="2.2" transform="rotate(14 22 12)" />
            <path d="M8 22 H28 L25 36 H11 Z" fill="#FFFFFF" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
          </g>

          {/* Monitor Stand & Base */}
          <rect
            x="342"
            y="251"
            width="68"
            height="8"
            rx="4"
            fill="#CBD5E1"
            stroke={INK}
            strokeWidth="2.4"
          />
          <path
            d="M368 251 L374 224 L388 224 L382 251 Z"
            fill="#E2E8F0"
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />

          {/* Monitor Housing (3/4 studio view angled slightly left toward boy) */}
          <rect
            x="306"
            y="126"
            width="144"
            height="101"
            rx="13"
            fill="#0F172A"
            stroke={INK}
            strokeWidth="2.8"
          />
          <rect
            x="304"
            y="126"
            width="138"
            height="100"
            rx="12"
            fill="#1E2B3A"
            stroke={INK}
            strokeWidth="2.8"
          />

          {/* Monitor Bright Screen */}
          <rect
            x="313"
            y="135"
            width="124"
            height="84"
            rx="7"
            fill="url(#sabhaScreenGlow)"
          />

          {/* Screen UI Contents: Window Dots + Official Sabha Logo + Status Pill */}
          <g clipPath="url(#sabhaMonitorScreenClip)">
            <circle cx="323" cy="143" r="2.2" fill={SHIRT} />
            <circle cx="330" cy="143" r="2.2" fill={GOLD} />
            <circle cx="337" cy="143" r="2.2" fill={SAGE} />

            {/* Subtle Sabha Emblem displayed on the system screen */}
            <image
              href="/images/sabha-emblem-tight.png"
              x="353"
              y="146"
              width="44"
              height="44"
              preserveAspectRatio="xMidYMid meet"
            />

            {/* Mini active UI pill bars underneath logo */}
            <rect
              x="344"
              y="196"
              width="62"
              height="8"
              rx="4"
              fill={signalActive || isSettled ? BLUE : '#CBD5E1'}
            />
            <rect
              x="355"
              y="208"
              width="40"
              height="4"
              rx="2"
              fill="#CBD5E1"
            />

            {/* Diagonal Glass Reflection Sheen */}
            <polygon
              points="296,135 322,135 294,219 268,219"
              fill="#FFFFFF"
              opacity="0.48"
              className="za-screen-glint"
            />
          </g>

          {/* Desk Tabletop */}
          <rect
            x="170"
            y="259"
            width="318"
            height="17"
            rx="8.5"
            fill="url(#sabhaDeskGrad)"
            stroke={INK}
            strokeWidth="2.8"
          />

          {/* Keyboard & Mouse sitting neatly on Desk */}
          <path
            d="M232 252 L284 252 L289 259 L227 259 Z"
            fill="#FFFFFF"
            stroke={INK}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <rect
            x="296"
            y="253"
            width="16"
            height="6"
            rx="3"
            fill="#FFFFFF"
            stroke={INK}
            strokeWidth="2.2"
          />
        </g>

        {/* ================= ERGONOMIC SWIVEL CHAIR + SEATED BOY ================= */}
        <g>
          {/* Chair Caster Base & Stem */}
          <path
            d="M140 274 L140 347"
            stroke={INK}
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M140 346 L104 367 M140 346 L176 367 M140 346 L140 368"
            stroke={INK}
            strokeWidth="3.8"
            strokeLinecap="round"
          />
          <circle cx="104" cy="369" r="4.5" fill="#475569" stroke={INK} strokeWidth="2" />
          <circle cx="140" cy="371" r="4.5" fill="#475569" stroke={INK} strokeWidth="2" />
          <circle cx="176" cy="369" r="4.5" fill="#475569" stroke={INK} strokeWidth="2" />

          {/* Chair Backrest */}
          <rect
            x="98"
            y="174"
            width="23"
            height="76"
            rx="10"
            fill={SAGE}
            stroke={INK}
            strokeWidth="2.8"
          />
          <path
            d="M110 250 L110 264 L126 264"
            fill="none"
            stroke={INK}
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Back Leg (slightly darker) */}
          <path
            d="M150 245 Q196 245 204 260 L212 346 L194 346 L186 268 L148 266 Z"
            fill={PANTS_SHADE}
            stroke={INK}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <path
            d="M192 346 H221 C226 346 229 354 227 360 H190 Z"
            fill="#F1F5F9"
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />

          {/* Chair Seat Cushion */}
          <rect
            x="105"
            y="256"
            width="78"
            height="15"
            rx="7.5"
            fill={SAGE_DARK}
            stroke={INK}
            strokeWidth="2.8"
          />

          {/* Front Seated Leg + Clean Sneaker */}
          <path
            d="M138 242 Q188 242 196 260 L202 349 L183 349 L176 268 L136 265 Z"
            fill={PANTS}
            stroke={INK}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <path
            d="M180 349 H214 C221 349 224 358 221 364 H178 Z"
            fill="#FFFFFF"
            stroke={INK}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <rect
            x="178"
            y="360"
            width="43"
            height="5"
            rx="2.5"
            fill={BLUE}
            stroke={INK}
            strokeWidth="1.6"
          />

          {/* Far/Left Arm reaching smoothly toward Keyboard */}
          <path
            d="M186 184 Q212 222 252 249"
            fill="none"
            stroke={INK}
            strokeWidth="18"
            strokeLinecap="round"
          />
          <path
            d="M186 184 Q212 222 252 249"
            fill="none"
            stroke={SHIRT_SHADE}
            strokeWidth="12.5"
            strokeLinecap="round"
          />
          <circle cx="253" cy="249" r="6.5" fill={SKIN} stroke={INK} strokeWidth="2.4" />

          {/* Seated Upper Body (Breathing Gently) */}
          <g className="za-boy-breathe">
            {/* Terracotta Hoodie Torso */}
            <path
              d="M134 176 C132 162 146 157 166 157 C184 157 194 166 192 184 L184 249 C171 253 144 252 132 246 Z"
              fill={SHIRT}
              stroke={INK}
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
            {/* Gold Collar/Hoodie Accent */}
            <path
              d="M148 160 C156 168 172 169 181 162"
              fill="none"
              stroke={GOLD}
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            {/* Subtle hoodie pocket seam */}
            <path
              d="M150 225 H179"
              stroke={SHIRT_SHADE}
              strokeWidth="2.5"
              strokeLinecap="round"
            />

            {/* Head & Expressive Face (Tilts smoothly up when looking at/pulling cord) */}
            <g
              style={{
                transform: `rotate(${headTilt}deg)`,
                transformOrigin: '164px 156px',
                transformBox: 'view-box',
              }}
            >
              {/* Neck */}
              <rect
                x="156"
                y="147"
                width="14"
                height="16"
                rx="6"
                fill={SKIN_SHADOW}
                stroke={INK}
                strokeWidth="2.4"
              />
              {/* Head Silhouette */}
              <circle
                cx="166"
                cy="128"
                r="24"
                fill={SKIN}
                stroke={INK}
                strokeWidth="2.8"
              />
              {/* Left Ear */}
              <circle cx="142" cy="130" r="6" fill={SKIN} stroke={INK} strokeWidth="2.5" />
              {/* Tousled Hair Swoop */}
              <path
                d="M140 124 C139 102 158 94 178 99 C190 102 195 113 189 120 C178 113 162 115 151 124 C147 126 142 126 140 124 Z"
                fill={HAIR}
                stroke={INK}
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
              {/* Hair tuft accent */}
              <path
                d="M158 100 C163 92 175 91 182 97"
                fill="none"
                stroke={HAIR}
                strokeWidth="4"
                strokeLinecap="round"
              />
              {/* Rosy Cheek & Smile */}
              <circle cx="164" cy="136" r="4" fill="#E47A61" opacity="0.34" />
              <path
                d="M170 140 Q177 144 183 138"
                fill="none"
                stroke={INK}
                strokeWidth="2.3"
                strokeLinecap="round"
              />
              {/* Blinking Eyes Facing Desk/Monitor */}
              <g
                className="za-boy-blink"
                style={{
                  transformOrigin: '176px 127px',
                  transformBox: 'view-box',
                }}
              >
                <ellipse cx="171" cy="127" rx="2.4" ry="3.2" fill={INK} />
                <ellipse cx="183" cy="127" rx="2.4" ry="3.2" fill={INK} />
                <circle cx="171.8" cy="125.8" r="0.9" fill="#FFFFFF" />
                <circle cx="183.8" cy="125.8" r="0.9" fill="#FFFFFF" />
              </g>
            </g>

            {/* Right Pulling Arm (IK-driven so hand locks onto cord ring cleanly) */}
            <g>
              {/* Ink Outline */}
              <path
                d={`M ${SHOULDER.x} ${SHOULDER.y} L ${hand.elbowX} ${hand.elbowY} L ${hand.handX} ${hand.handY}`}
                fill="none"
                stroke={INK}
                strokeWidth="19"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Terracotta Sleeve */}
              <path
                d={`M ${SHOULDER.x} ${SHOULDER.y} L ${hand.elbowX} ${hand.elbowY} L ${hand.handX} ${hand.handY}`}
                fill="none"
                stroke={SHIRT}
                strokeWidth="13.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Cuff Accent */}
              <circle
                cx={hand.handX}
                cy={hand.handY}
                r="7.5"
                fill={SKIN}
                stroke={INK}
                strokeWidth="2.6"
              />
              {/* Thumb/Finger wrap visual cue when gripping ring */}
              {gripRing && (
                <circle
                  cx={hand.handX + 2}
                  cy={hand.handY - 1}
                  r="3.2"
                  fill={SKIN_SHADOW}
                  stroke={INK}
                  strokeWidth="1.6"
                />
              )}
            </g>
          </g>
        </g>

        {/* Accessible Transparent Hit Target on the Pull Ring so user can click to tug anytime */}
        <g
          role="button"
          tabIndex={0}
          aria-label="Pull hanging thread to animate login card"
          onClick={handleManualPull}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleManualPull();
            }
          }}
          className="cursor-pointer focus:outline-none"
        >
          <title>Pull thread</title>
          <rect
            x={THREAD_X - 28}
            y={RING_REST_Y - 26 + cordDrop}
            width="56"
            height="72"
            rx="18"
            fill="transparent"
          />
          {isSettled && (
            <g opacity="0.68" className="transition-opacity hover:opacity-100">
              <path
                d={`M${THREAD_X - 5} ${RING_REST_Y + 37} L${THREAD_X} ${RING_REST_Y + 42} L${THREAD_X + 5} ${RING_REST_Y + 37}`}
                fill="none"
                stroke={BLUE}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}
