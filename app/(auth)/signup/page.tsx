import { SignupForm } from "@/components/auth/signup-form";

export const metadata = { title: "Create account | Cortex" };

export default function SignupPage() {
  return (
    <div>
      <h1 className="font-display text-4xl font-semibold tracking-tight">Create your account</h1>
      <p className="mt-2 text-muted-foreground">
        Then add a first document to get going.
      </p>
      <div className="mt-8">
        <SignupForm />
      </div>
    </div>
  );
}
