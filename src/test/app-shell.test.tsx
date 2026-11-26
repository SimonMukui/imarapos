import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/pos/AppShell";

const base = {
  page: "dashboard" as const,
  onNavigate: vi.fn(),
  businesses: [{ id: "b1", name: "FDK", currency: "KES" }],
  active: { id: "b1", name: "FDK", currency: "KES" },
  onSwitch: vi.fn(),
  onNewBusiness: vi.fn(),
  userName: "Jane",
  userEmail: "jane@example.com",
  onSignOut: vi.fn(),
};

function renderShell(role: "owner" | "manager" | "cashier") {
  render(
    <AppShell {...base} canManage={role !== "cashier"} isOwner={role === "owner"}>
      <p>content</p>
    </AppShell>,
  );
  // the desktop sidebar is always rendered
  return within(screen.getAllByRole("navigation")[0]!);
}

const labels = (nav: ReturnType<typeof within>) =>
  nav.getAllByRole("button").map((b: HTMLElement) => b.textContent?.trim());

describe("navigation by role", () => {
  it("cashiers only see selling and lookup pages", () => {
    const nav = renderShell("cashier");
    expect(labels(nav)).toEqual([
      "Dashboard",
      "Point of sale",
      "Sales",
      "Shifts",
      "Inventory",
      "Suppliers",
      "Customers",
    ]);
  });

  it("managers also see purchasing, team, reports and expenses, but not settings", () => {
    const names = labels(renderShell("manager"));
    expect(names).toEqual(
      expect.arrayContaining(["Purchase orders", "Team", "Reports", "Expenses"]),
    );
    expect(names).not.toContain("Settings");
  });

  it("owners see everything, grouped under section headings", () => {
    const nav = renderShell("owner");
    expect(labels(nav)).toContain("Settings");
    for (const heading of ["Sell", "Stock", "People", "Business"])
      expect(nav.getByText(heading)).toBeTruthy();
  });

  it("does not list unfinished pages", () => {
    const names = labels(renderShell("owner"));
    expect(names).not.toContain("Payments");
    expect(screen.queryByText("Soon")).toBeNull();
  });

  it("hides group headings that would be empty", () => {
    const nav = renderShell("cashier");
    expect(nav.queryByText("Business")).toBeNull();
  });

  it("marks the current page", () => {
    const nav = renderShell("owner");
    expect(nav.getByRole("button", { name: "Dashboard" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });
});
