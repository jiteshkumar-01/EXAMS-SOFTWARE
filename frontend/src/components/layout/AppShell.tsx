import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  FileText,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  X
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';

export interface NavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  badge?: number;
}

interface AppShellProps {
  title: string;
  navItems: NavItem[];
  children: React.ReactNode;
}

export function AppShell({ title, navItems, children }: AppShellProps) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-neutral-900 border-r border-neutral-200 dark:border-neutral-800">
      <div>
        <div className="flex h-14 items-center gap-2.5 border-b border-neutral-200 px-4 dark:border-neutral-800">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-600 text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <span className="text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
              MockTest Pro
            </span>
            <span className="block text-[10px] font-medium uppercase tracking-wider text-neutral-500">
              {user?.role === 'admin' ? 'Admin Console' : 'Student Portal'}
            </span>
          </div>
        </div>

        <nav className="p-2.5 space-y-0.5">
          {navItems.map((item) => {
            const active =
              location.pathname === item.to ||
              (item.to !== '/admin' && item.to !== '/student' && location.pathname.startsWith(item.to));
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-neutral-200 p-3 dark:border-neutral-800">
        <div className="mb-2.5 flex items-center gap-2.5 px-1">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-xs font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
            {user?.name?.charAt(0).toUpperCase() || 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-neutral-900 dark:text-neutral-100">
              {user?.name}
            </p>
            <p className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">{user?.email}</p>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100 flex overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden md:block w-60 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="fixed inset-0 bg-neutral-950/50" onClick={() => setMobileOpen(false)} />
          <div className="relative z-50 w-64 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-neutral-200 bg-white/95 backdrop-blur-xs px-4 sm:px-6 dark:border-neutral-800 dark:bg-neutral-900/95">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen((v) => !v)}
              className="md:hidden shrink-0 rounded-md p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
              aria-label="Toggle navigation"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <h1 className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100 sm:text-base">
              {title}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {user?.studentCode && (
              <span className="hidden sm:inline-flex items-center gap-1 rounded border border-neutral-200 bg-neutral-50 px-2 py-1 font-mono text-[11px] text-neutral-600 dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-300">
                <FileText className="h-3 w-3 text-brand-600" />
                {user.studentCode}
              </span>
            )}
            <button
              onClick={toggleTheme}
              className="rounded-md border border-neutral-200 p-1.5 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800"
              aria-label="Toggle dark mode"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
