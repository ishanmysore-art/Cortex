"use client";

import { ViewTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, FileText, House, LogOut, MessageCircle, Search } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { CommandBar } from "@/components/app/command-bar";
import { Wordmark } from "@/components/brand/wordmark";
import { ActionMenu } from "@/components/ui/action-menu";
import { dashboardNav, isActiveNav } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const DOCK_ICONS: Record<string, typeof House> = {
  "/dashboard": House,
  "/dashboard/notes": FileText,
  "/dashboard/search": Search,
  "/dashboard/ask": MessageCircle,
  "/dashboard/model": Compass,
};

export function TopBar({ email }: { email: string }) {
  const pathname = usePathname();

  return (
    <>
      <a
        href="#content"
        className="fixed left-4 top-2 z-50 -translate-y-20 rounded-[10px] bg-you px-4 py-2 text-on-you focus:translate-y-0"
      >
        Skip to content
      </a>
      <header
        style={{ viewTransitionName: "site-bar" }}
        className="sticky top-0 z-30 border-b border-border bg-background pt-[env(safe-area-inset-top)]"
      >
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
          <Wordmark href="/dashboard" />
          <nav aria-label="Main" className="ml-6 hidden h-full md:flex">
            {dashboardNav.map((item) => {
              const isActive = isActiveNav(item, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative flex items-center px-3.5 text-[15px] transition-colors",
                    isActive ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                  {isActive && (
                    <ViewTransition name="nav-marker">
                      <span className="absolute inset-x-3.5 -bottom-px h-[3px] rounded-t-full bg-you" />
                    </ViewTransition>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <CommandBar />
            <ActionMenu
              label="Account"
              heading={email}
              trigger={
                <span className="grid h-8 w-8 place-items-center rounded-full border border-control text-sm font-medium uppercase text-foreground">
                  {email.charAt(0) || "?"}
                </span>
              }
              items={[{ label: "Sign out", icon: <LogOut className="h-4 w-4" />, onSelect: () => void signOut() }]}
            />
          </div>
        </div>
      </header>

      <nav
        aria-label="Main"
        style={{ viewTransitionName: "site-dock" }}
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {dashboardNav.map((item) => {
          const isActive = isActiveNav(item, pathname);
          const Icon = DOCK_ICONS[item.href];
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex h-16 flex-col items-center justify-center gap-1 text-xs",
                isActive ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {isActive && (
                <ViewTransition name="dock-marker">
                  <span className="absolute inset-x-5 -top-px h-[3px] rounded-b-full bg-you" />
                </ViewTransition>
              )}
              <Icon className="h-5 w-5" aria-hidden />
              {item.shortLabel ?? item.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
