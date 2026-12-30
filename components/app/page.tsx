import { type ReactNode, ViewTransition } from "react";

/** Wraps a page so it settles in, and the last one leaves, on navigation. */
export function Page({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      <main id="content" className="flex flex-1 flex-col">
        {children}
      </main>
    </ViewTransition>
  );
}
