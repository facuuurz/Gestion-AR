import { cn } from "@/lib/utils";

/** Fondo del login. Es solo CSS: la versión animada en canvas usaba un núcleo entero del procesador. */
export function BeamsBackground({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <div
      className={cn("relative min-h-dvh w-full overflow-hidden bg-neutral-950 flex items-center justify-center py-8", className)}
      style={{
        backgroundImage: [
          "linear-gradient(118deg, transparent 18%, rgb(56 130 246 / .22) 26%, transparent 34%)",
          "linear-gradient(121deg, transparent 38%, rgb(99 102 241 / .28) 47%, transparent 56%)",
          "linear-gradient(116deg, transparent 58%, rgb(34 178 220 / .2) 66%, transparent 74%)",
          "linear-gradient(120deg, transparent 76%, rgb(79 110 246 / .18) 84%, transparent 92%)",
        ].join(", "),
      }}
    >
      {children}
    </div>
  );
}
