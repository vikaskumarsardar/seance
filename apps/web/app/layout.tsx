import type { Metadata } from 'next';
import { ThemeProvider, SeanceProvider } from '@seance/client';

export const metadata: Metadata = {
  title: 'Séance',
  description: 'Real-time multiplayer skeleton',
};

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? 'ws://localhost:3001';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <ThemeProvider>
          <SeanceProvider wsUrl={WS_URL}>
            {children}
          </SeanceProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
