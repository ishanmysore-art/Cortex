import { Features } from "@/components/layout/features";
import { Footer } from "@/components/layout/footer";
import { Header } from "@/components/layout/header";
import { Hero } from "@/components/layout/hero";
import { createClient } from "@/lib/supabase/server";

export default async function Home() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isSignedIn = user !== null;

  return (
    <>
      <Header isSignedIn={isSignedIn} />
      <main className="flex-1 overflow-x-clip">
        <Hero isSignedIn={isSignedIn} />
        <Features />
      </main>
      <Footer isSignedIn={isSignedIn} />
    </>
  );
}
