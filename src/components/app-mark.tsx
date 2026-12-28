import Image from "next/image";

/**
 * Brand mark: the Savora app icon (deep sage tile with a cream cookbook and sprout).
 *
 * The same artwork ships as `src/app/icon.png`, `src/app/apple-icon.png` and
 * `src/app/favicon.ico`, so the browser tab, the header, and the auth pages stay in sync.
 * Decorative: the app name always sits next to it.
 */
export function AppMark({ className }: { className?: string }) {
  return (
    <Image
      src="/savora-icon.png"
      alt=""
      width={512}
      height={512}
      sizes="96px"
      className={className}
      aria-hidden="true"
    />
  );
}
