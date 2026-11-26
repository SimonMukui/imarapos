import type { LucideIcon } from "lucide-react";
import { MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type RowMenuItem = {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
  hidden?: boolean;
};

/** One compact "⋯" button holding a row's secondary actions, so lists stay calm. */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const shown = items.filter((item) => !item.hidden);
  if (shown.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
        className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MoreHorizontal size={16} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {shown.map(({ label: text, icon: Icon, onSelect, danger }) => (
          <DropdownMenuItem
            key={text}
            onSelect={onSelect}
            className={danger ? "text-rose-600 focus:text-rose-600" : undefined}
          >
            {Icon && <Icon size={14} />} {text}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
