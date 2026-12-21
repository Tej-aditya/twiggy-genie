import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Twiggy Genie · AI Food Ordering over MCP',
  description: 'Order food from any AI assistant or Twiggy Genie over Streamable HTTP MCP with code-enforced guardrails.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="bg-[#090B10] font-sans text-zinc-100 antialiased selection:bg-orange-500/30">
        {children}
      </body>
    </html>
  );
}
