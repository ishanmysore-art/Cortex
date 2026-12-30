import type { Metadata, Viewport } from "next";
import { Funnel_Display, Funnel_Sans } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";

const headline = Funnel_Display({ variable: "--font-headline", subsets: ["latin"] });
const text = Funnel_Sans({ variable: "--font-text", subsets: ["latin"] });

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eff3f3" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1215" },
  ],
};

export const metadata: Metadata = {
  title: "Cortex: remember what you thought, and why",
  description:
    "Cortex reads your notes, answers from them with sources, and keeps a dated record of your goals and beliefs as they change.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${headline.variable} ${text.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
