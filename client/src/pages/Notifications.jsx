import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check } from 'lucide-react';
import { api, formatIST } from '../services/api.js';
import { EditorialCard, EmptyState, StatusBadge } from '../components/ui/Primitives.jsx';

export default function Notifications() {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const data = await api.getNotifications();
      setNotifications(data.notifications || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markRead = async (id) => {
    await api.markNotificationRead(id);
    setNotifications((prev) =>
      prev.map((n) => (n._id === id ? { ...n, readAt: new Date().toISOString() } : n))
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amberburn">
          Event Alerts
        </p>
        <h1 className="mt-1 font-editorial text-3xl font-bold text-espresso">Notifications</h1>
      </div>

      {loading ? (
        <div className="rx-card rounded-2xl p-6 text-sm text-walnut">Loading alerts...</div>
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="All caught up"
          description="Notifications for candidate matches, adaptive questions, disputes, and recovery approvals appear here."
        />
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <EditorialCard
              key={n._id}
              className={n.readAt ? 'opacity-80' : 'border-amberburn/45 bg-champagne/20'}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <StatusBadge value={n.type} />
                    <span className="text-xs text-walnut/75">{formatIST(n.createdAt)}</span>
                  </div>
                  <p className="text-sm font-medium text-espresso">{n.safeMessage}</p>
                  <div className="flex flex-wrap gap-3 pt-1 text-xs font-semibold text-amberburn">
                    {n.investigationId && (
                      <Link to={`/investigations/${n.investigationId}`} className="hover:underline">
                        Open Case File →
                      </Link>
                    )}
                    {n.type === 'RECOVERY_AUTHORIZED' && (
                      <Link to="/recovery" className="hover:underline">
                        Issue Pickup Code →
                      </Link>
                    )}
                    {n.type === 'CLAIM_DISPUTED' && (
                      <Link to="/verify" className="hover:underline">
                        View Claim Status →
                      </Link>
                    )}
                  </div>
                </div>
                {!n.readAt && (
                  <button
                    type="button"
                    onClick={() => markRead(n._id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-walnut/25 bg-ivory px-3 py-1.5 text-xs font-semibold text-walnut hover:bg-champagne/40"
                  >
                    <Check className="h-3.5 w-3.5" /> Mark Read
                  </button>
                )}
              </div>
            </EditorialCard>
          ))}
        </div>
      )}
    </div>
  );
}
