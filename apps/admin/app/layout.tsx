import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: "OpsAgent — Centre d'approbation",
  description: "Le dashboard d'OpsAgent : comprendre, approuver, vérifier.",
};

const NAV = [
  { href: '/', label: 'Runs' },
  { href: '/approvals', label: 'Approbations' },
  { href: '/tools', label: 'Outils MCP' },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-screen bg-ops-bg font-sans text-ops-text antialiased">
        <header className="border-b border-ops-border bg-ops-surface">
          <div className="mx-auto flex max-w-5xl items-center gap-6 px-6 py-3">
            <span className="flex items-center gap-2 font-mono text-lg font-bold tracking-wide">
              <span className="ops-pulse inline-block h-2 w-2 rounded-full bg-ops-ok" aria-hidden="true" />
              OpsAgent
            </span>
            <nav className="flex gap-4 text-sm">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="cursor-pointer text-ops-muted transition-colors duration-150 hover:text-ops-text"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <span className="ml-auto hidden font-mono text-xs italic text-ops-muted md:inline">
              « L'humain décide. L'agent exécute. »
            </span>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>

        <footer className="mx-auto max-w-5xl px-6 pb-6">
          <p className="border-t border-ops-border pt-4 font-mono text-xs tracking-wide text-ops-muted">
            lecture libre <span className="text-ops-ok">·</span> écriture approuvée{' '}
            <span className="text-ops-ok">·</span> publication validée
          </p>
        </footer>
      </body>
    </html>
  );
}
