import type { Metadata } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import "./globals.css";
import Providers from "./providers";

// Display font for headings (Bricolage Grotesque: friendly, consumer-brand
// character - not the generic Inter/Geist look). Body copy uses Figtree.
const bricolage = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
  // Without opsz, next/font serves the 14pt text cut at every size; this
  // lets headlines use the display design the font was drawn with.
  axes: ["opsz"],
});

const figtree = Figtree({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NextUp - Watch YouTube Together",
  description: "Create a room, share the link, and watch YouTube videos in perfect sync with your friends. Queue up videos together and vote on what plays next.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${bricolage.variable} ${figtree.variable} antialiased`}
      >
        <Providers>
        {children}
        </Providers>
      </body>
    </html>
  );
}
