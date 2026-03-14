import type { Metadata } from "next";
import "@/app/globals.css";

export const metadata: Metadata = {
  title: "Trinetra Exam Engine",
  description: "Full-stack exam platform for GATE-style test delivery, administration, and analytics."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

