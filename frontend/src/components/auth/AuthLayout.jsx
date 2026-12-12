
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import '../../styles/animated-auth.css';
import { AnimatedBackground } from '../backgrounds/AnimatedBackground';
import { ZoomLogo } from '../common/ZoomLogo';
import { GlassCard } from '../ui/GlassCard';
import { BoyAtSystemScene } from './BoyAtSystemScene';

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
  );
}

/**
 * Shared animated authentication stage layout:
 * - Warm studio canvas backdrop (Sabha #F8F7F4)
 * - Header with Sabha brand logo and separate Sign in & Create account action pills
 * - Boy sitting in front of his computer system pulling a hanging thread to drop/reveal the form
 * - Right-aligned transparent glassmorphic card housing auth forms & social logos
 */
export function AuthLayout({
  variant = 'login',
  title,
  subtitle,
  shake = false,
  animatePull = true,
  footer,
  children,
}) {
  const isLogin = variant === 'login';
  const location = useLocation();
  const bounceTimerRef = useRef(null);

  const [shouldAnimate] = useState(() => animatePull && !prefersReducedMotion());
  const [playTrigger, setPlayTrigger] = useState(0);
  const [revealEpoch, setRevealEpoch] = useState(0);
  const [formRevealed, setFormRevealed] = useState(
    () => !animatePull || prefersReducedMotion()
  );
  const [pullBounce, setPullBounce] = useState(false);

  useEffect(() => {
    if (formRevealed) return undefined;
    // Safety guard so a backgrounded/throttled tab never leaves the auth card hidden.
    const fallbackTimer = window.setTimeout(() => {
      setFormRevealed(true);
    }, 950);
    return () => window.clearTimeout(fallbackTimer);
  }, [formRevealed, revealEpoch]);

  useEffect(() => {
    return () => {
      if (bounceTimerRef.current) {
        window.clearTimeout(bounceTimerRef.current);
      }
    };
  }, []);

  const triggerPullEntrance = useCallback(() => {
    if (prefersReducedMotion()) {
      setFormRevealed(true);
      return;
    }
    if (bounceTimerRef.current) {
      window.clearTimeout(bounceTimerRef.current);
    }
    setPullBounce(false);
    setFormRevealed(false);
    setRevealEpoch((n) => n + 1);
    setPlayTrigger((n) => n + 1);
  }, []);

  const handleHeaderActionClick = useCallback(
    (targetPath) => () => {
      if (location.pathname === targetPath) {
        triggerPullEntrance();
      }
    },
    [location.pathname, triggerPullEntrance]
  );

  const handlePullTriggered = useCallback(() => {
    setFormRevealed((prev) => {
      if (!prev) {
        return true;
      }
      if (bounceTimerRef.current) {
        window.clearTimeout(bounceTimerRef.current);
      }
      setPullBounce(true);
      bounceTimerRef.current = window.setTimeout(() => {
        setPullBounce(false);
      }, 600);
      return prev;
    });
  }, []);

  const cardMotionClass = !formRevealed
    ? 'za-form-pull-waiting'
    : pullBounce
      ? 'za-form-pull-tug'
      : shouldAnimate || revealEpoch > 0
        ? 'za-form-pull-reveal'
        : '';

  return (
    <div className="za-auth-root flex flex-col justify-between px-3.5 py-3.5 sm:px-6 sm:py-6 lg:px-10 lg:py-7">
      <AnimatedBackground animateOnce={false} />

      {/* Top Navigation: Sabha Brand Left & Separate Sign in / Create account Options Right */}
      <header className="za-hero-in relative z-10 mx-auto flex w-full max-w-[1180px] flex-wrap items-center justify-between gap-2 sm:gap-4">
        <Link
          to="/"
          aria-label="Sabha"
          className="za-focus-ring inline-flex min-h-[44px] min-w-0 items-center px-1 py-1 transition hover:opacity-90 sm:min-h-[54px]"
        >
          <ZoomLogo
            variant="horizontal"
            decorative
            emblemClassName="h-8 w-auto sm:h-12 lg:h-14"
            wordmarkSizeClass="text-[18px] sm:text-[26px] lg:text-[28px]"
            taglineSizeClass="text-[6.5px] sm:text-[9.5px] lg:text-[10px]"
          />
        </Link>

        <nav aria-label="Account access" className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          <Link
            to="/login"
            state={{ fromIntro: true }}
            onClick={handleHeaderActionClick('/login')}
            aria-current={isLogin ? 'page' : undefined}
            className={`za-focus-ring za-header-pill inline-flex min-h-[38px] items-center justify-center whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold sm:min-h-[42px] sm:px-5 sm:py-2 sm:text-sm ${
              isLogin
                ? 'bg-[#0B5CFF] text-white shadow-[0_6px_16px_-4px_rgba(11,92,255,0.42)] hover:bg-[#094EE0] active:bg-[#073DB8]'
                : 'border border-[#0F172A]/14 bg-white/85 text-[#0F172A] shadow-xs backdrop-blur-md hover:border-[#0F172A]/28 hover:bg-white active:bg-[#F8FAFC]'
            }`}
          >
            Sign in
          </Link>
          <Link
            to="/register"
            state={{ fromIntro: true }}
            onClick={handleHeaderActionClick('/register')}
            aria-current={!isLogin ? 'page' : undefined}
            className={`za-focus-ring za-header-pill inline-flex min-h-[38px] items-center justify-center whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold sm:min-h-[42px] sm:px-5 sm:py-2 sm:text-sm ${
              !isLogin
                ? 'bg-[#0B5CFF] text-white shadow-[0_6px_16px_-4px_rgba(11,92,255,0.42)] hover:bg-[#094EE0] active:bg-[#073DB8]'
                : 'border border-[#0F172A]/14 bg-white/85 text-[#0F172A] shadow-xs backdrop-blur-md hover:border-[#0F172A]/28 hover:bg-white active:bg-[#F8FAFC]'
            }`}
          >
            Create account
          </Link>
        </nav>
      </header>

      {/* Main Split Stage: Boy Sitting at System & Pulling Thread (Left / Top Mobile) + Right-Aligned Frosted Form */}
      <main className="relative z-10 mx-auto my-auto grid w-full max-w-[1180px] grid-cols-1 items-center gap-3 py-2 sm:gap-5 sm:py-4 md:grid-cols-[minmax(0,1fr)_minmax(320px,395px)] md:gap-6 lg:grid-cols-[minmax(0,1.15fr)_420px] lg:gap-12">
        {/* Boy seated in front of his computer system pulling a hanging thread to bring in the form */}
        <section
          aria-label="Sabha boy at computer desk animation"
          className="za-stage-section relative flex h-[170px] w-full items-center justify-center min-[390px]:h-[205px] sm:h-[240px] md:h-[400px] lg:h-[450px]"
        >
          <BoyAtSystemScene
            initialAnimated={shouldAnimate}
            playTrigger={playTrigger}
            onPullTriggered={handlePullTriggered}
          />
        </section>

        {/* Right Side: Frosted Auth Form Card revealed by the thread pull */}
        <div className="relative mx-auto w-full max-w-[420px] md:mx-0 md:ml-auto">
          <div className={`relative w-full ${cardMotionClass}`.trim()}>
            <GlassCard entrance={false} shake={shake} paddingClass="p-5 sm:p-7 lg:p-8">
              <div
                key={variant}
                className={formRevealed ? 'za-form-ready' : 'za-form-waiting'}
              >
                <div className="za-stagger-0 mb-4 sm:mb-5">
                  <h1 className="za-readable-text text-[22px] font-bold tracking-tight text-[#0F172A] sm:text-[26px]">
                    {title}
                  </h1>
                  {subtitle && (
                    <p className="za-readable-text mt-1 text-xs font-medium text-[#475569] sm:text-sm">
                      {subtitle}
                    </p>
                  )}
                </div>

                {children}
              </div>

              {footer && (
                <div className="za-readable-text mt-5 border-t border-[#0F172A]/10 pt-4 text-center text-xs font-medium text-[#475569] sm:mt-6 sm:pt-5 sm:text-sm">
                  {footer}
                </div>
              )}
            </GlassCard>
          </div>
        </div>
      </main>

      <div aria-hidden="true" className="h-2 sm:h-4" />
    </div>
  );
}
