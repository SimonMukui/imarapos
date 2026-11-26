import { useState } from "react";
import {
  BarChart3,
  Boxes,
  Check,
  ChevronDown,
  ClipboardList,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Receipt,
  Settings2,
  ShoppingCart,
  Truck,
  Users,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Business, Page } from "./types";

type NavItem = {
  id: Page;
  label: string;
  icon: typeof Boxes;
  managersOnly?: boolean;
  ownersOnly?: boolean;
};
type NavGroup = { label: string | null; items: NavItem[] };

const NAV: NavGroup[] = [
  { label: null, items: [{ id: "dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    label: "Sell",
    items: [
      { id: "pos", label: "Point of sale", icon: ShoppingCart },
      { id: "sales", label: "Sales", icon: Receipt },
      { id: "shifts", label: "Shifts", icon: Clock },
    ],
  },
  {
    label: "Stock",
    items: [
      { id: "inventory", label: "Inventory", icon: Boxes },
      { id: "suppliers", label: "Suppliers", icon: Truck },
      { id: "purchases", label: "Purchase orders", icon: ClipboardList, managersOnly: true },
    ],
  },
  {
    label: "People",
    items: [
      { id: "customers", label: "Customers", icon: Users },
      { id: "team", label: "Team", icon: UsersRound, managersOnly: true },
    ],
  },
  {
    label: "Business",
    items: [
      { id: "reports", label: "Reports", icon: BarChart3, managersOnly: true },
      { id: "expenses", label: "Expenses", icon: Wallet, managersOnly: true },
      { id: "settings", label: "Settings", icon: Settings2, ownersOnly: true },
    ],
  },
];

type Props = {
  page: Page;
  onNavigate: (page: Page) => void;
  businesses: Business[];
  active: Business | null;
  onSwitch: (id: string) => void;
  onNewBusiness: () => void;
  userName: string;
  userEmail: string;
  onSignOut: () => void;
  canManage: boolean;
  isOwner: boolean;
  children: React.ReactNode;
};

export function AppShell(p: Props) {
  const [open, setOpen] = useState(false);
  const initials = (p.userName || p.userEmail || "?").trim().slice(0, 1).toUpperCase();
  const visible = (item: NavItem) =>
    (!item.managersOnly || p.canManage) && (!item.ownersOnly || p.isOwner);

  const nav = (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-6">
      {NAV.map((group) => {
        const items = group.items.filter(visible);
        if (items.length === 0) return null;
        return (
          <div key={group.label ?? "top"} className="space-y-1">
            {group.label && (
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </p>
            )}
            {items.map(({ id, label, icon: Icon }) => {
              const current = p.page === id;
              return (
                <button
                  key={id}
                  aria-current={current ? "page" : undefined}
                  onClick={() => {
                    p.onNavigate(id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${current ? "bg-primary text-primary-foreground shadow-sm" : "text-foreground/80 hover:bg-muted"}`}
                >
                  <Icon size={17} /> <span className="flex-1 text-left">{label}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  const sidebar = (
    <div className="flex h-full flex-col gap-5 py-5">
      <div className="flex items-center gap-2.5 px-6">
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Boxes size={20} />
        </span>
        <span className="text-lg font-semibold tracking-tight">
          Kioo<span className="text-primary">POS</span>
        </span>
      </div>
      {nav}
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 hidden w-60 border-r bg-card lg:block">
        {sidebar}
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-card shadow-xl">
            <button
              className="absolute right-3 top-3 rounded-md p-2 text-muted-foreground"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur sm:px-8">
          <button
            className="rounded-md p-2 hover:bg-muted lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <span className="truncate text-sm font-medium">{p.active?.name}</span>

          <DropdownMenu>
            <DropdownMenuTrigger
              className="ml-auto flex items-center gap-2 rounded-full border bg-card py-1 pl-1 pr-2.5 text-sm hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Account menu"
            >
              <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                {initials}
              </span>
              <ChevronDown size={14} className="text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="font-normal">
                <span className="block truncate text-sm font-medium">
                  {p.userName || "Account"}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{p.userEmail}</span>
              </DropdownMenuLabel>
              {p.businesses.length > 1 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs text-muted-foreground">
                    Switch business
                  </DropdownMenuLabel>
                  {p.businesses.map((b) => (
                    <DropdownMenuItem key={b.id} onSelect={() => p.onSwitch(b.id)}>
                      <span className="flex-1 truncate">{b.name}</span>
                      {b.id === p.active?.id && <Check size={14} />}
                    </DropdownMenuItem>
                  ))}
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={p.onNewBusiness}>
                <Plus size={14} /> New business
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={p.onSignOut}>
                <LogOut size={14} /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-8 sm:py-8">{p.children}</main>
      </div>
    </div>
  );
}
