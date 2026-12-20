import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { BookMarked, LayoutDashboard, LogOut, Menu, PenLine, Sun } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Logo } from "@/components/Logo";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { profileQuery } from "@/lib/stories";
import { ThemeToggle } from "@/lib/theme";

const linkBase =
  "flex items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground";
const linkActive =
  "border-border! bg-accent! text-foreground! shadow-[inset_2px_0_0_var(--electric)]";

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: profile } = useQuery(profileQuery);
  const name = profile?.name || profile?.email?.split("@")[0] || "Storyteller";

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="flex h-full flex-col gap-8 p-5">
      <Link to="/dashboard" onClick={onNavigate} aria-label="StoryVerse AI dashboard">
        <Logo />
      </Link>

      <nav className="flex flex-col gap-1.5" aria-label="Main">
        <Link
          to="/dashboard"
          onClick={onNavigate}
          className={linkBase}
          activeOptions={{ exact: true, includeHash: true }}
          activeProps={{ className: linkActive }}
        >
          <LayoutDashboard className="size-4.5" /> Dashboard
        </Link>
        <Link
          to="/create"
          onClick={onNavigate}
          className={linkBase}
          activeProps={{ className: linkActive }}
        >
          <PenLine className="size-4.5" /> Create New Story
        </Link>
        <Link
          to="/dashboard"
          hash="stories"
          onClick={onNavigate}
          className={linkBase}
          activeOptions={{ exact: true, includeHash: true }}
          activeProps={{ className: linkActive }}
        >
          <BookMarked className="size-4.5" /> My Stories
        </Link>
      </nav>

      <div className="flex items-center justify-between border-t border-border px-3 pt-5 text-sm text-muted-foreground">
        <span className="flex items-center gap-3">
          <Sun className="size-4.5" /> Theme
        </span>
        <ThemeToggle />
      </div>

      <div className="mt-auto flex flex-col gap-3">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-1">
          <span className="grid size-10 place-items-center rounded-full bg-(image:--gradient-brand) font-display text-lg text-primary-foreground">
            {name.charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-foreground">{name}</span>
            <span className="block truncate text-xs text-muted-foreground">{profile?.email}</span>
          </span>
        </div>
        <button type="button" onClick={handleSignOut} className={linkBase}>
          <LogOut className="size-4.5" /> Logout
        </button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="bg-cosmic min-h-screen text-foreground lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen border-r border-border bg-sidebar/80 backdrop-blur-md lg:block">
        <SidebarBody />
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-background/85 px-4 py-3 backdrop-blur-md lg:hidden">
          <Logo />
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger
              aria-label="Open menu"
              className="grid size-10 place-items-center rounded-lg border border-border text-foreground"
            >
              <Menu className="size-5" />
            </SheetTrigger>
            <SheetContent side="left" className="w-72 border-border bg-sidebar p-0">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SidebarBody onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 lg:py-10">{children}</main>
      </div>
    </div>
  );
}
