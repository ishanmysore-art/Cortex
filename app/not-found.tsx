import Link from "next/link";
import { MessageScreen } from "@/components/app/message-screen";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <MessageScreen
      title="Nothing here"
      action={
        <Button asChild>
          <Link href="/">Go to the start</Link>
        </Button>
      }
    >
      This page doesn&rsquo;t exist, or it has moved.
    </MessageScreen>
  );
}
