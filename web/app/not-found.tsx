// The fallback for an address outside both language groups (for example /anything). Each language group has its own
// not-found page; this one sits outside their layouts, so it loads Geist itself and shows the same English page
// (header, strip and a way home) instead of a bare page in the browser's default font.
import { Geist } from "next/font/google";
import "./globals.css";
import { NotFoundPage } from "@/components/not-found-page";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export default function NotFound() {
  return (
    <html lang="en">
      <body className="min-h-full flex flex-col">
        {/* The font goes on a wrapper: Next may not keep attributes set on <html> in this file. */}
        <div className={`${geistSans.variable} flex flex-1 flex-col font-sans antialiased`}>
          <NotFoundPage lang="en" />
        </div>
      </body>
    </html>
  );
}
