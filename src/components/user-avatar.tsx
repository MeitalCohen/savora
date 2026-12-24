import { avatarInitial } from "@/lib/avatar";
import { cn } from "@/lib/cn";

/**
 * Emoji avatar when the user picked one, otherwise the first letter of their name.
 * Used in the header and on the profile page.
 */
export function UserAvatar({
  avatar,
  displayName,
  username,
  className,
}: {
  avatar: string | null;
  displayName: string;
  username: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-semibold leading-none text-accent",
        className,
      )}
    >
      {avatar ?? avatarInitial(displayName, username)}
    </span>
  );
}
