/**
 * Frosted Sabha studio glass card container with subtle specular rim,
 * accessible surface contrast, and focus-within elevation.
 */
export function GlassCard({
  children,
  className = '',
  paddingClass = 'p-5 sm:p-7 lg:p-8',
  entrance = false,
  shake = false,
}) {
  return (
    <div
      className={`za-glass-border w-full overflow-hidden rounded-[20px] sm:rounded-[24px] ${
        entrance ? 'za-card-enter' : ''
      } ${shake ? 'za-card-shake' : ''}`.trim()}
    >
      <div className={`za-glass-surface text-[#0F172A] ${paddingClass} ${className}`}>
        {children}
      </div>
    </div>
  );
}
