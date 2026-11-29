// app/layout.tsx
import type { Metadata } from 'next';
import '@fontsource/instrument-serif';
import '@fontsource-variable/inter';
import '@fontsource/cormorant-garamond/500-italic.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'NextGen Buildathon 2',
  description: 'Event Check-In & Meal Verification',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
