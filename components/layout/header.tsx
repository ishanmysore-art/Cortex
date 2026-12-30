import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";

export function Header({ isSignedIn }: { isSignedIn: boolean }) {
  return (
    <header className="mx-auto flex h-20 w-full max-w-7xl items-center justify-between px-4 sm:px-8">
      <Wordmark href="/" />
      <nav aria-label="Account" className="flex items-center gap-2">
        {isSignedIn ? (
          <Button size="sm" asChild>
            <Link href="/dashboard">Open Cortex</Link>
          </Button>
        ) : (
          <>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/login">Sign in</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/signup">Create account</Link>
            </Button>
          </>
        )}
      </nav>
    </header>
  );
}
