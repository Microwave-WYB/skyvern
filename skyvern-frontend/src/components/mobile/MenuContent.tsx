/**
 * A phone menu's body: solid, a light shadow, and no open or close animation (a fading menu left a see-through
 * copy of itself over the panel it opened).
 */
import { type ComponentPropsWithoutRef } from "react";
import { DropdownMenuContent } from "@/components/ui/dropdown-menu";
import { cn } from "@/util/utils";

export function MenuContent({
  className,
  ...rest
}: ComponentPropsWithoutRef<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      align="end"
      className={cn("min-w-44 !animate-none shadow-sm", className)}
      {...rest}
    />
  );
}
