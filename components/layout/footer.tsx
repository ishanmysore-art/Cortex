import Link from "next/link";
import { Button } from "@/components/ui/button";

export function Footer({ isSignedIn }: { isSignedIn: boolean }) {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-4 py-14 sm:px-8">
        <p className="font-display text-2xl font-semibold tracking-tight">Start with one document.</p>
        <Button size="lg" asChild>
          <Link href={isSignedIn ? "/dashboard/notes" : "/signup"}>{isSignedIn ? "Add a document" : "Create your account"}</Link>
        </Button>
      </div>
    </footer>
  );
}
