/**
 * Subtle radial-masked dark coordinate grid layer.
 */
export function GridBackground() {
  return (
    <div
      aria-hidden="true"
      className="za-grid-pattern pointer-events-none fixed inset-0"
      style={{ pointerEvents: 'none' }}
    />
  );
}
