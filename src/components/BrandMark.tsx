/**
 * ngPAY Orbit — "Orbit Split" brand mark.
 *
 * Three arcs (wallet / yield / spend) orbiting one core: the user.
 * This is the only approved logo mark. Do not redraw, recolour, or replace
 * it; see BRAND.md for the full identity rules and approved asset files.
 */
export function BrandMark({ className = "w-9 h-9" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 240"
      role="img"
      aria-label="ngPAY Orbit"
      className={className}
    >
      <path
        d="M106.1 41.2 A80 80 0 0 1 189.3 160.0"
        fill="none"
        stroke="#10B981"
        strokeWidth="27"
        strokeLinecap="round"
      />
      <path
        d="M165.9 185.5 A80 80 0 0 1 42.7 140.7"
        fill="none"
        stroke="#34D399"
        strokeWidth="27"
        strokeLinecap="round"
      />
      <path
        d="M41.2 106.1 A80 80 0 0 1 106.1 41.2"
        fill="none"
        stroke="#F59E0B"
        strokeWidth="27"
        strokeLinecap="round"
      />
      <circle cx="120" cy="120" r="35" fill="#F3F7F5" />
      <circle cx="120" cy="120" r="14" fill="#10B981" />
      <circle cx="183" cy="71" r="13" fill="#F59E0B" />
    </svg>
  );
}
