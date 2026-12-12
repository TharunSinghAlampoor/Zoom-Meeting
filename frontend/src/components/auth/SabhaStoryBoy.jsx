/**
 * Architectural flat-vector character matching the Sabha logo palette & linework.
 * Supports synchronized choreography poses (`pushing`, `surprised`, `walking`,
 * `attached-side` for md+ desktop/tablet, and `attached-top` peeking for mobile).
 */
export function SabhaStoryBoy({ pose = 'attached-side', className = '' }) {

  if (pose === 'attached-top') {
    return (
      <svg
        viewBox="0 0 96 68"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`pointer-events-none select-none overflow-visible ${className}`.trim()}
      >
        <g className="za-boy-breathe">
          {/* Torso / Shoulders peeking above form border */}
          <path
            d="M25 56 C25 40, 34 34, 48 34 C62 34, 71 40, 71 56 L25 56 Z"
            fill="#D85A43"
            stroke="#15202E"
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          {/* Ochre collar trim */}
          <path
            d="M39 35 Q48 41 57 35"
            stroke="#D9B15F"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Head */}
          <circle
            cx="48"
            cy="23"
            r="13.5"
            fill="#F3C6A5"
            stroke="#15202E"
            strokeWidth="2.3"
          />
          {/* Hair cap + swept bang */}
          <path
            d="M34.5 21 C34.5 11.5, 42 7.5, 50 8 C58.5 8.5, 62.5 14, 61.5 21.5 C57.5 16.5, 50.5 15.5, 44.5 17 C40.5 18, 37.5 19.5, 34.5 21 Z"
            fill="#1B2432"
            stroke="#15202E"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Eyes (animated blink) */}
          <g className="za-boy-blink" style={{ transformOrigin: '48px 23px' }}>
            <circle cx="43.5" cy="23.5" r="1.5" fill="#15202E" />
            <circle cx="52.5" cy="23.5" r="1.5" fill="#15202E" />
          </g>
          {/* Warm smile */}
          <path
            d="M44.5 28.5 Q48 31.5 51.5 28.5"
            stroke="#15202E"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* Hands gripping onto top edge of transparent card */}
          <ellipse
            cx="30"
            cy="55"
            rx="5.5"
            ry="4.2"
            fill="#F3C6A5"
            stroke="#15202E"
            strokeWidth="2.2"
          />
          <ellipse
            cx="66"
            cy="55"
            rx="5.5"
            ry="4.2"
            fill="#F3C6A5"
            stroke="#15202E"
            strokeWidth="2.2"
          />
        </g>
      </svg>
    );
  }

  if (pose === 'pushing') {
    return (
      <svg
        viewBox="0 0 96 118"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`pointer-events-none select-none overflow-visible ${className}`.trim()}
      >
        {/* Floor Contact Shadow */}
        <ellipse cx="44" cy="111" rx="22" ry="4.5" fill="rgba(21, 32, 46, 0.14)" />

        {/* Back Leg */}
        <g className="za-boy-leg-b" style={{ transformOrigin: '40px 72px' }}>
          <path
            d="M40 72 L30 96 L26 105"
            stroke="#3B5364"
            strokeWidth="9.5"
            strokeLinecap="round"
          />
          <path
            d="M40 72 L30 96 L26 105"
            stroke="#15202E"
            strokeWidth="2.1"
            strokeLinecap="round"
            opacity="0.28"
          />
          <rect
            x="20"
            y="102"
            width="16"
            height="7.5"
            rx="3.75"
            fill="#FFFFFF"
            stroke="#15202E"
            strokeWidth="2.1"
          />
        </g>

        {/* Forward Lean Group */}
        <g transform="rotate(15 44 74)">
          {/* Back Arm pushing */}
          <path
            d="M48 48 L72 44"
            stroke="#B94834"
            strokeWidth="7.5"
            strokeLinecap="round"
          />

          {/* Front Leg */}
          <g className="za-boy-leg-a" style={{ transformOrigin: '45px 72px' }}>
            <path
              d="M45 72 L52 96 L56 105"
              stroke="#527266"
              strokeWidth="9.5"
              strokeLinecap="round"
            />
            <rect
              x="50"
              y="102"
              width="17"
              height="7.5"
              rx="3.75"
              fill="#FFFFFF"
              stroke="#15202E"
              strokeWidth="2.1"
            />
          </g>

          {/* Torso */}
          <rect
            x="33"
            y="38"
            width="23"
            height="36"
            rx="10"
            fill="#D85A43"
            stroke="#15202E"
            strokeWidth="2.3"
          />
          {/* Ochre stripe accent */}
          <path
            d="M36 53 H53"
            stroke="#D9B15F"
            strokeWidth="4"
            strokeLinecap="round"
          />

          {/* Head */}
          <circle
            cx="48"
            cy="24"
            r="12.5"
            fill="#F3C6A5"
            stroke="#15202E"
            strokeWidth="2.3"
          />
          {/* Swept Hair */}
          <path
            d="M35.5 22 C35.5 13, 42.5 9, 50 9.5 C57.5 10, 61 15, 60 22 C56 17, 49.5 16.5, 44 18 C40 19, 37.5 20.5, 35.5 22 Z"
            fill="#1B2432"
            stroke="#15202E"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Focused eyes & determined brow */}
          <circle cx="52.5" cy="23.5" r="1.5" fill="#15202E" />
          <path
            d="M49.5 19.5 L55 20.5"
            stroke="#15202E"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d="M50 28.5 Q53 29.5 55.5 28"
            stroke="#15202E"
            strokeWidth="1.7"
            strokeLinecap="round"
          />

          {/* Front Pushing Arm & Hand */}
          <path
            d="M46 47 L73 48"
            stroke="#D85A43"
            strokeWidth="8.5"
            strokeLinecap="round"
          />
          <path
            d="M46 47 L73 48"
            stroke="#15202E"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.22"
          />
          <circle
            cx="75"
            cy="47.5"
            r="4.6"
            fill="#F3C6A5"
            stroke="#15202E"
            strokeWidth="2.1"
          />
        </g>
      </svg>
    );
  }

  if (pose === 'surprised') {
    return (
      <svg
        viewBox="0 0 96 118"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`pointer-events-none select-none overflow-visible ${className}`.trim()}
      >
        <ellipse cx="48" cy="112" rx="18" ry="3.5" fill="rgba(21, 32, 46, 0.11)" />
        {/* Exclamation surprise marks */}
        <path
          d="M27 14 L22 7 M33 10 L32 3"
          stroke="#D85A43"
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {/* Subtle startle lift */}
        <g transform="translate(0 -7) rotate(-6 48 64)">
          {/* Raised startled arms */}
          <path
            d="M36 46 L23 30"
            stroke="#D85A43"
            strokeWidth="7.5"
            strokeLinecap="round"
          />
          <circle cx="22" cy="28" r="4.2" fill="#F3C6A5" stroke="#15202E" strokeWidth="2.1" />

          {/* Legs */}
          <path d="M42 74 L37 101" stroke="#3B5364" strokeWidth="9" strokeLinecap="round" />
          <path d="M54 74 L59 101" stroke="#527266" strokeWidth="9" strokeLinecap="round" />
          <rect x="30" y="99" width="14" height="7" rx="3.5" fill="#FFFFFF" stroke="#15202E" strokeWidth="2.1" />
          <rect x="53" y="99" width="14" height="7" rx="3.5" fill="#FFFFFF" stroke="#15202E" strokeWidth="2.1" />

          {/* Torso */}
          <rect
            x="36"
            y="40"
            width="23"
            height="36"
            rx="10"
            fill="#D85A43"
            stroke="#15202E"
            strokeWidth="2.3"
          />
          <path d="M39 54 H56" stroke="#D9B15F" strokeWidth="4" strokeLinecap="round" />

          {/* Head */}
          <circle cx="48" cy="24" r="12.8" fill="#F3C6A5" stroke="#15202E" strokeWidth="2.3" />
          <path
            d="M35.5 22 C35.5 12, 43 8, 50.5 8.5 C58 9, 61.5 14.5, 60.5 22 C56 16.5, 49.5 16, 44 17.5 C40 18.5, 37.5 20.5, 35.5 22 Z"
            fill="#1B2432"
            stroke="#15202E"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Wide surprised eyes & 'o' mouth */}
          <circle cx="43.5" cy="23.5" r="2" fill="#15202E" />
          <circle cx="52.5" cy="23.5" r="2" fill="#15202E" />
          <circle cx="48" cy="30" r="2.3" fill="#15202E" />

          {/* Front raised arm */}
          <path
            d="M57 46 L69 29"
            stroke="#D85A43"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <circle cx="70" cy="27" r="4.3" fill="#F3C6A5" stroke="#15202E" strokeWidth="2.1" />
        </g>
      </svg>
    );
  }

  if (pose === 'walking') {
    return (
      <svg
        viewBox="0 0 96 118"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`pointer-events-none select-none overflow-visible ${className}`.trim()}
      >
        <ellipse cx="48" cy="111" rx="19" ry="4" fill="rgba(21, 32, 46, 0.13)" />
        {/* Back Arm */}
        <g className="za-boy-arm-b" style={{ transformOrigin: '44px 46px' }}>
          <path d="M44 46 L38 69" stroke="#B94834" strokeWidth="7" strokeLinecap="round" />
          <circle cx="38" cy="71" r="4" fill="#F3C6A5" stroke="#15202E" strokeWidth="2" />
        </g>

        {/* Back Leg */}
        <g className="za-boy-leg-b" style={{ transformOrigin: '44px 74px' }}>
          <path d="M44 74 L41 103" stroke="#3B5364" strokeWidth="9" strokeLinecap="round" />
          <rect x="36" y="101" width="15" height="7" rx="3.5" fill="#FFFFFF" stroke="#15202E" strokeWidth="2.1" />
        </g>

        {/* Front Leg */}
        <g className="za-boy-leg-a" style={{ transformOrigin: '49px 74px' }}>
          <path d="M49 74 L52 103" stroke="#527266" strokeWidth="9" strokeLinecap="round" />
          <rect x="47" y="101" width="15" height="7" rx="3.5" fill="#FFFFFF" stroke="#15202E" strokeWidth="2.1" />
        </g>

        {/* Torso */}
        <rect
          x="36"
          y="39"
          width="23"
          height="36"
          rx="10"
          fill="#D85A43"
          stroke="#15202E"
          strokeWidth="2.3"
        />
        <path d="M39 53 H56" stroke="#D9B15F" strokeWidth="4" strokeLinecap="round" />

        {/* Head */}
        <circle cx="48" cy="24" r="12.5" fill="#F3C6A5" stroke="#15202E" strokeWidth="2.3" />
        <path
          d="M35.5 22 C35.5 13, 42.5 9, 50 9.5 C57.5 10, 61 15, 60 22 C56 17, 49.5 16.5, 44 18 C40 19, 37.5 20.5, 35.5 22 Z"
          fill="#1B2432"
          stroke="#15202E"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="52" cy="23.5" r="1.5" fill="#15202E" />
        <path d="M49.5 28.5 Q52.5 30.5 55 28.5" stroke="#15202E" strokeWidth="1.7" strokeLinecap="round" />

        {/* Front Swinging Arm */}
        <g className="za-boy-arm-a" style={{ transformOrigin: '48px 46px' }}>
          <path d="M48 46 L55 69" stroke="#D85A43" strokeWidth="8" strokeLinecap="round" />
          <circle cx="56" cy="71" r="4.3" fill="#F3C6A5" stroke="#15202E" strokeWidth="2.1" />
        </g>
      </svg>
    );
  }

  // Default: `attached-side` leaning casually right against the left border of the Login / Register card
  return (
    <svg
      viewBox="0 0 96 118"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-visible ${className}`.trim()}
    >
      <ellipse cx="47" cy="111" rx="20" ry="4" fill="rgba(21, 32, 46, 0.14)" />
      <g className="za-boy-breathe">
        {/* Back/Standing Leg */}
        <path d="M44 74 L43 104" stroke="#3B5364" strokeWidth="9.5" strokeLinecap="round" />
        <rect x="37" y="101" width="16" height="7.5" rx="3.75" fill="#FFFFFF" stroke="#15202E" strokeWidth="2.1" />

        {/* Relaxed Front Crossed Leg */}
        <path d="M51 74 L58 88 L49 104" stroke="#527266" strokeWidth="9.2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="44" y="101" width="15" height="7.5" rx="3.75" fill="#FFFFFF" stroke="#15202E" strokeWidth="2.1" />

        {/* Torso gently tilted toward card */}
        <g transform="rotate(4 48 58)">
          <rect
            x="35"
            y="39"
            width="24"
            height="36"
            rx="10"
            fill="#D85A43"
            stroke="#15202E"
            strokeWidth="2.3"
          />
          <path d="M38 53 H56" stroke="#D9B15F" strokeWidth="4" strokeLinecap="round" />
        </g>

        {/* Left relaxed arm at side */}
        <path d="M38 46 L34 67" stroke="#B94834" strokeWidth="7.5" strokeLinecap="round" />
        <circle cx="34" cy="69" r="4.2" fill="#F3C6A5" stroke="#15202E" strokeWidth="2.1" />

        {/* Head looking warmly toward user / form */}
        <circle cx="48" cy="24" r="12.8" fill="#F3C6A5" stroke="#15202E" strokeWidth="2.3" />
        <path
          d="M35.2 22 C35.2 12.5, 42.5 8.5, 50 9 C57.8 9.5, 61.5 14.5, 60.5 22 C56.5 16.5, 49.5 16, 44 17.5 C40 18.5, 37.5 20.5, 35.2 22 Z"
          fill="#1B2432"
          stroke="#15202E"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <g className="za-boy-blink" style={{ transformOrigin: '48px 23.5px' }}>
          <circle cx="44" cy="23.5" r="1.5" fill="#15202E" />
          <circle cx="53" cy="23.5" r="1.5" fill="#15202E" />
        </g>
        <path d="M45 28.5 Q48.5 31.5 52 28.5" stroke="#15202E" strokeWidth="1.8" strokeLinecap="round" />

        {/* Right arm reaching out onto & gripping the transparent form edge */}
        <path
          d="M57 46 L73 48 L80 51"
          stroke="#D85A43"
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx="82"
          cy="51.5"
          r="5"
          fill="#F3C6A5"
          stroke="#15202E"
          strokeWidth="2.2"
        />
      </g>
    </svg>
  );
}
