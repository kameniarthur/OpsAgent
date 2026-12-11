import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: "OpsAgent — Centre d'approbation",
  description: "Le dashboard d'OpsAgent : comprendre, approuver, vérifier.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-screen bg-slate-50 text-slate-800 antialiased">
        <header className="border-b border-slate-800 bg-[#14213a] text-white">
          <div className="mx-auto flex max-w-5xl items-center gap-6 px-6 py-3">
            <span className="text-lg font-semibold tracking-wide">OpsAgent</span>
            <nav className="flex gap-4 text-sm text-slate-200">
              <Link className="hover:underline" href="/">
                Runs
              </Link>
              <Link className="hover:underline" href="/approvals">
                Approbations
              </Link>
              <Link className="hover:underline" href="/tools">
                Outils MCP
              </Link>
            </nav>
            <span className="ml-auto hidden text-xs italic text-slate-300 md:inline">
              « L'humain décide. L'agent exécute. »
            </span>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>

        <footer className="mx-auto max-w-5xl px-6 pb-6 text-xs text-slate-400">
          lecture libre · écriture approuvée · publication validée
        </footer>
      </body>
    </html>
  );
}
