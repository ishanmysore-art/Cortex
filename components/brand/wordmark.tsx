import Link from "next/link";

/** The loop the oscillator settles into, reduced to a mark. */
export function Wordmark({ href, className }: { href: string; className?: string }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center gap-2 font-display text-lg font-semibold tracking-tight">
      <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" strokeWidth="2.25" strokeLinecap="round">
        <path d="M4.5 15.5C4 9 9.5 3.5 15 4.5s6 7.5 2.5 11.5" stroke="var(--you)" />
        <path d="M17.5 16C14.5 19.5 9 21 6.5 19" stroke="var(--source)" />
        <circle cx="11.5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      </svg>
      <span className={className}>Cortex</span>
    </Link>
  );
}
