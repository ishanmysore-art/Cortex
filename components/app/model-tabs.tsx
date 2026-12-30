import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/dashboard/model", label: "Now" },
  { href: "/dashboard/model/changes", label: "Over time" },
];

/** The two ways to look at the model: where you stand, and how you got there. */
export function ModelTabs({ current }: { current: "Now" | "Over time" }) {
  return (
    <nav aria-label="Your model" className="mt-7 flex gap-7 border-b border-border">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.label === current ? "page" : undefined}
          className={cn(
            "-mb-px flex min-h-11 items-center border-b-2 text-lg transition-colors",
            tab.label === current
              ? "border-you font-medium text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
