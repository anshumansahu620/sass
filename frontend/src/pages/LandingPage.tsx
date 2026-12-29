import { Link } from 'react-router-dom';
import { ArrowRight, Building2, GitBranch, MessageSquare } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function LandingPage() {
  const { isAuthenticated, isInitializing } = useAuth();

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <header className="border-b border-hairline bg-surface">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5 font-semibold text-base tracking-tight">
            <span className="h-7 w-7 rounded bg-accent text-white flex items-center justify-center text-xs font-mono">
              S
            </span>
            <span>Synapse</span>
          </div>
          <div className="flex items-center gap-3">
            {!isInitializing && isAuthenticated ? (
              <Link
                to="/workspaces"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-accent hover:bg-accentHover text-white text-sm font-medium transition-colors"
              >
                Open Workspace
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3.5 py-2 rounded-md border border-hairline bg-surface hover:bg-mutedSurface text-sm font-medium transition-colors"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="px-4 py-2 rounded-md bg-accent hover:bg-accentHover text-white text-sm font-medium transition-colors"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl mx-auto px-6 py-16 w-full animate-page-enter">
        <section className="max-w-2xl space-y-5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full border border-hairline bg-surface text-xs font-mono text-inkMuted">
            Django + Express Socket.IO + Neon PostgreSQL
          </div>
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-tight">
            Structured workspaces, private messaging, and critical-path scheduling.
          </h1>
          <p className="text-base text-inkMuted leading-relaxed">
            Organize teams into organisations and role-scoped groups, collaborate in real-time group channels or personal vaults, and model project dependencies as validated PERT DAGs.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {!isInitializing && isAuthenticated ? (
              <Link
                to="/workspaces"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-accent hover:bg-accentHover text-white text-sm font-medium transition-colors"
              >
                Open Workspace
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-accent hover:bg-accentHover text-white text-sm font-medium transition-colors"
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md border border-hairline bg-surface hover:bg-mutedSurface text-sm font-medium transition-colors"
                >
                  Sign In
                </Link>
              </>
            )}
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-16">
          <div className="p-6 rounded-lg border border-hairline bg-surface space-y-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm">
            <div className="h-9 w-9 rounded-md border border-hairline bg-mutedSurface flex items-center justify-center text-accent">
              <Building2 className="h-4 w-4" />
            </div>
            <h2 className="text-base font-semibold">Group Workspaces</h2>
            <p className="text-sm text-inkMuted leading-relaxed">
              Create organisations, spin up groups, and manage admin or member access controls backed by JWT authentication.
            </p>
          </div>

          <div className="p-6 rounded-lg border border-hairline bg-surface space-y-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm">
            <div className="h-9 w-9 rounded-md border border-hairline bg-mutedSurface flex items-center justify-center text-accent">
              <MessageSquare className="h-4 w-4" />
            </div>
            <h2 className="text-base font-semibold">Encrypted-Access Messaging</h2>
            <p className="text-sm text-inkMuted leading-relaxed">
              Multi-room group channels and isolated personal storage rooms with atomic Postgres membership checks and instant revocation.
            </p>
          </div>

          <div className="p-6 rounded-lg border border-hairline bg-surface space-y-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm">
            <div className="h-9 w-9 rounded-md border border-hairline bg-mutedSurface flex items-center justify-center text-accent">
              <GitBranch className="h-4 w-4" />
            </div>
            <h2 className="text-base font-semibold">PERT Critical-Path DAG</h2>
            <p className="text-sm text-inkMuted leading-relaxed">
              Define optimistic, likely, and pessimistic durations, enforce cycle-free dependencies, and visualize ES/EF/LS/LF and slack.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
