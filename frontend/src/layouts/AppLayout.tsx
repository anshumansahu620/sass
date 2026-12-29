import React from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Building2, GitBranch, LogOut, MessageSquare, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { claims, profile, groups, activeGroupId, setActiveGroupId, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleGroupSwitch = (nextGroupId: string) => {
    setActiveGroupId(nextGroupId);
    const path = window.location.pathname;
    if (path.startsWith('/messages')) {
      navigate(nextGroupId ? `/messages/${nextGroupId}` : '/messages');
    } else if (path.startsWith('/pert')) {
      navigate(nextGroupId ? `/pert/${nextGroupId}` : '/pert');
    }
  };

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
      isActive
        ? 'bg-mutedSurface text-ink border border-hairline'
        : 'text-inkMuted hover:text-ink hover:bg-mutedSurface/60'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-hairline">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-5 min-w-0">
            <Link to="/workspaces" className="flex items-center gap-2 font-semibold text-sm tracking-tight shrink-0">
              <span className="h-6 w-6 rounded bg-accent text-white flex items-center justify-center text-xs font-mono">
                S
              </span>
              <span>Synapse</span>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              <NavLink to="/workspaces" className={navClass}>
                <Building2 className="h-3.5 w-3.5" />
                <span>Workspaces</span>
              </NavLink>
              <NavLink
                to={activeGroupId ? `/messages/${activeGroupId}` : '/messages'}
                className={navClass}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Messages</span>
              </NavLink>
              <NavLink
                to={activeGroupId ? `/pert/${activeGroupId}` : '/pert'}
                className={navClass}
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span>PERT Visualizer</span>
              </NavLink>
              <NavLink to="/settings/security" className={navClass}>
                <Shield className="h-3.5 w-3.5" />
                <span>Security</span>
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {groups.length > 0 && (
              <label className="hidden sm:flex items-center gap-1.5 text-xs text-inkMuted">
                <span>Group:</span>
                <select
                  value={activeGroupId}
                  onChange={(e) => handleGroupSwitch(e.target.value)}
                  className="bg-canvas border border-hairline rounded-md px-2.5 py-1 text-xs text-ink focus:outline-none focus:border-accent max-w-[180px]"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.group_name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <Link
              to="/settings/security"
              title="Profile & Security Settings"
              className="hidden lg:inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border border-hairline bg-mutedSurface hover:bg-surface text-[11px] font-mono text-inkMuted transition-colors"
            >
              {profile?.avatar ? (
                <img
                  src={profile.avatar}
                  alt={profile.username}
                  className="h-5 w-5 rounded-full object-cover border border-hairline"
                />
              ) : (
                <span className="h-5 w-5 rounded-full bg-accent/15 text-accent font-semibold inline-flex items-center justify-center uppercase">
                  {(claims?.username || 'U').slice(0, 1)}
                </span>
              )}
              <span>@{profile?.username || claims?.username || `user_${claims?.user_id || '?'}`}</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-hairline bg-surface hover:bg-mutedSurface text-xs font-medium text-ink transition-colors"
            >
              <LogOut className="h-3.5 w-3.5 text-inkMuted" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Mobile sub-nav */}
        <nav className="md:hidden flex items-center gap-1 px-4 pb-2 overflow-x-auto border-t border-hairline/60 pt-2">
          <NavLink to="/workspaces" className={navClass}>
            Workspaces
          </NavLink>
          <NavLink to={activeGroupId ? `/messages/${activeGroupId}` : '/messages'} className={navClass}>
            Messages
          </NavLink>
          <NavLink to={activeGroupId ? `/pert/${activeGroupId}` : '/pert'} className={navClass}>
            PERT
          </NavLink>
          <NavLink to="/settings/security" className={navClass}>
            Security
          </NavLink>
        </nav>
      </header>

      <main key={location.pathname} className="flex-1 flex flex-col min-h-0 animate-page-enter">
        {children}
      </main>
    </div>
  );
}
