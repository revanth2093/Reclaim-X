import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  Compass,
  FilePlus2,
  KeyRound,
  LogOut,
  Menu,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { usePolling } from '../hooks/usePolling.js';

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);

  const loadUnread = async () => {
    if (!user) return false;
    try {
      const data = await api.getNotifications();
      const unread = (data.notifications || []).filter((notification) => !notification.readAt).length;
      setUnreadCount(unread);
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    loadUnread();
  }, [user]);

  usePolling(loadUnread, 4500, Boolean(user));

  const navItems = [
    { to: '/dashboard', label: 'Case Desk', icon: Compass },
    { to: '/report', label: 'Report Item', icon: FilePlus2 },
    { to: '/verify', label: 'Claims & Proof', icon: ShieldCheck },
    { to: '/recovery', label: 'Recovery', icon: KeyRound },
    { to: '/notifications', label: 'Alerts', icon: Bell, badge: unreadCount },
  ];

  if (user?.role === 'admin') {
    navItems.push({ to: '/admin/disputes', label: 'Arbitration Desk', icon: Scale });
  }

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-walnut/15 bg-ivory/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link to={user ? '/dashboard' : '/'} className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl text-ivory font-editorial font-bold text-lg shadow-card"
              style={{ background: 'linear-gradient(135deg,#5B4632,#C8792C)' }}
            >
              R
            </div>
            <div>
              <span className="font-editorial text-lg font-bold tracking-tight text-espresso">
                RECLAIM <span className="text-amberburn">X</span>
              </span>
              <p className="hidden text-[11px] uppercase tracking-[0.18em] text-walnut/75 sm:block">
                Autonomous Detective · {user?.campusId || 'NIAT'}
              </p>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                      isActive
                        ? 'bg-walnut text-ivory shadow-sm'
                        : 'text-walnut hover:bg-champagne/40 hover:text-espresso'
                    }`
                  }
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                  {item.badge > 0 && (
                    <span className="rounded-full bg-amberburn px-1.5 py-0.2 text-[11px] font-bold text-ivory">
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            {user && (
              <div className="hidden text-right sm:block">
                <p className="text-xs font-semibold text-espresso">{user.name}</p>
                <p className="text-[11px] uppercase tracking-wider text-walnut/75">{user.role}</p>
              </div>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="hidden items-center gap-1.5 rounded-xl border border-walnut/20 px-3 py-1.5 text-xs font-semibold text-walnut hover:bg-champagne/40 md:inline-flex"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="rounded-xl border border-walnut/20 p-2 text-walnut md:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="border-t border-walnut/15 bg-ivory px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                        isActive ? 'bg-walnut text-ivory' : 'text-walnut hover:bg-champagne/40'
                      }`
                    }
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    {item.badge > 0 && (
                      <span className="rounded-full bg-amberburn px-2 py-0.5 text-xs font-bold text-ivory">
                        {item.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2 flex items-center gap-2 rounded-xl border border-walnut/20 px-3.5 py-2 text-sm font-semibold text-walnut"
              >
                <LogOut className="h-4 w-4" /> Sign out ({user?.name})
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
