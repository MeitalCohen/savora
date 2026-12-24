/**
 * Inline brand mark used in the header. It mirrors `src/app/favicon.ico` / `icon.png`
 * (terracotta tile with a cream cooking pot and steam) so the tab and the app stay in sync.
 */
export function AppMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="savora-mark-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c26332" />
          <stop offset="1" stopColor="#8b3d16" />
        </linearGradient>
      </defs>

      <rect width="1024" height="1024" rx="225" fill="url(#savora-mark-bg)" />

      <g
        fill="none"
        stroke="#faf7f2"
        strokeOpacity="0.86"
        strokeWidth="34"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M418 352 L427.9 345.5 L436.4 339 L442 332.5 L444 326 L442 319.5 L436.4 313 L427.9 306.5 L418 300 L408.1 293.5 L399.6 287 L394 280.5 L392 274 L394 267.5 L399.6 261 L408.1 254.5 L418 248 L427.9 241.5 L436.4 235 L442 228.5 L444 222 L442 215.5 L436.4 209 L427.9 202.5 L418 196" />
        <path d="M606 352 L596.1 345.5 L587.6 339 L582 332.5 L580 326 L582 319.5 L587.6 313 L596.1 306.5 L606 300 L615.9 293.5 L624.4 287 L630 280.5 L632 274 L630 267.5 L624.4 261 L615.9 254.5 L606 248 L596.1 241.5 L587.6 235 L582 228.5 L580 222 L582 215.5 L587.6 209 L596.1 202.5 L606 196" />
      </g>

      <g fill="#faf7f2">
        <rect x="300" y="535" width="424" height="265" rx="72" />
        <rect x="196" y="568" width="122" height="62" rx="31" />
        <rect x="706" y="568" width="122" height="62" rx="31" />
        <rect x="266" y="498" width="492" height="68" rx="34" />
        <rect x="288" y="423" width="448" height="74" rx="37" />
        <circle cx="512" cy="396" r="40" />
      </g>

      <rect x="302" y="495" width="420" height="10" fill="#a04c22" />
    </svg>
  );
}
