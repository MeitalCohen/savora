import { ThemeToggle } from "@/components/theme-toggle";

/** Centered auth card with the light/dark switch in the corner. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative flex flex-1 flex-col px-4 py-8 sm:py-12">
      <div className="absolute end-4 top-4 z-10 sm:end-6 sm:top-6">
        <ThemeToggle className="border border-line bg-surface" />
      </div>
      <div className="flex flex-1 items-center justify-center pb-12">
        <div className="card w-full max-w-md p-6">{children}</div>
      </div>
    </main>
  );
}
