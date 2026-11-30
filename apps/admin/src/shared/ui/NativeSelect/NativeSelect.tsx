import { ChevronDownIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../../lib/index.js";

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <span className={cn("relative block min-w-0 max-w-full", className)}>
      <select
        {...props}
        className="h-9 w-full min-w-0 appearance-none truncate rounded-md border border-input bg-background ps-3 pe-9 text-sm"
      />
      <span className="pointer-events-none absolute inset-y-px end-px flex items-center pe-3">
        <ChevronDownIcon
          aria-hidden="true"
          className="size-4 shrink-0 opacity-50 forced-colors:opacity-100"
        />
      </span>
    </span>
  );
}
