/**
 * Friendly cookbook line illustration for the empty library. Drawn inline so it follows the
 * active light/dark theme without shipping another asset.
 */
export function LibraryEmptyIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 140"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {/* rays */}
      <path d="M100 10v12M70 22l7 10M130 22l-7 10" />
      {/* open book */}
      <path d="M100 42c-12-8-30-9-46-6v62c16-3 34-2 46 6 12-8 30-9 46-6V36c-16-3-34-2-46 6Z" />
      <path d="M100 42v62" />
      <path d="M62 38c9-1 21 0 30 4M138 38c-9-1-21 0-30 4" />
      {/* sprout on the left page */}
      <path d="M78 84c0-10 3-18 9-24" />
      <path d="M82 72c-7 0-12-4-14-10 7 0 12 4 14 10Z" />
      <path d="M86 64c0-7 4-12 10-15 0 7-3 12-10 15Z" />
      {/* text lines on the right page */}
      <path d="M116 56h20M116 66h16M116 76h20M116 86h12" />
    </svg>
  );
}
