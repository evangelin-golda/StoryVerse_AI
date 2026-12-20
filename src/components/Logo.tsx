import { Feather } from "lucide-react";

import { cn } from "@/lib/utils";

export function Logo({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Feather
        className={cn(
          "shrink-0 text-electric drop-shadow-[0_0_10px_var(--electric)]",
          size === "lg" ? "size-9" : "size-7",
        )}
        strokeWidth={1.6}
      />
      <span
        className={cn(
          "font-display tracking-wide whitespace-nowrap text-foreground",
          size === "lg" ? "text-3xl" : "text-xl",
        )}
      >
        StoryVerse AI
      </span>
    </span>
  );
}
