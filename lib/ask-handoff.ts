/**
 * Carries a question typed elsewhere to the Ask page.
 *
 * Kept in memory rather than the URL, so reloading never asks twice and a link
 * from outside cannot ask on the user's behalf.
 */
let pending: string | null = null;

export function handOffQuestion(question: string) {
  pending = question;
  return `/dashboard/ask?new=${Date.now().toString(36)}`;
}

export function takeQuestion() {
  const question = pending;
  pending = null;
  return question;
}
