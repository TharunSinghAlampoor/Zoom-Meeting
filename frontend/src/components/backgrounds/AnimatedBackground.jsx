import { AuthAmbientCanvas } from './AuthAmbientCanvas';

/**
 * Clean flowing Sabha studio canvas backdrop (#F8F7F4) driving the Sabha logo
 * push -> rebound-split -> merge choreography and resting left-side Sabha brand mark.
 */
export function AnimatedBackground({
  animateOnce = false,
  leftStageRef = null,
  cardRef = null,
  boyActorRef = null,
  onBoyPoseChange,
  onComplete,
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{ pointerEvents: 'none' }}
    >
      <AuthAmbientCanvas
        animateOnce={animateOnce}
        leftStageRef={leftStageRef}
        cardRef={cardRef}
        boyActorRef={boyActorRef}
        onBoyPoseChange={onBoyPoseChange}
        onComplete={onComplete}
      />
    </div>
  );
}
