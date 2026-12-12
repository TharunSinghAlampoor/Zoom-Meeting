/**
 * Warm architectural studio light backdrop (#F8F7F4) with gently drifting Sabha tonal glow.
 */
export function AuroraBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden bg-[#F8F7F4]"
      style={{ pointerEvents: 'none' }}
    >
      <div
        className="za-aurora-drift absolute -inset-[12%]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 16% 20%, rgba(216, 90, 67, 0.11) 0%, transparent 42%), radial-gradient(circle at 84% 80%, rgba(127, 166, 151, 0.14) 0%, transparent 46%), radial-gradient(circle at 76% 18%, rgba(217, 177, 95, 0.12) 0%, transparent 38%), radial-gradient(circle at 22% 84%, rgba(11, 92, 255, 0.08) 0%, transparent 40%)',
        }}
      />
    </div>
  );
}
