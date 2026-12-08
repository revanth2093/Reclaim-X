import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, KeyRound, ShieldAlert } from 'lucide-react';
import { api, formatIST } from '../services/api.js';
import { EditorialCard, EmptyState, StatusBadge } from '../components/ui/Primitives.jsx';

export default function Recovery() {
  const [claims, setClaims] = useState([]);
  const [issuedCodes, setIssuedCodes] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const data = await api.myClaims();
      setClaims(data.claims || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleIssue = async (foundReportId) => {
    setError('');
    try {
      const res = await api.issuePickupCode(foundReportId, { reissue: true });
      setIssuedCodes((p) => ({ ...p, [foundReportId]: res }));
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const approvedOrRecovered = claims.filter(
    (c) => c.isApprovedForPickup || c.status === 'RECOVERED'
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amberburn">
          Secure Custody Release
        </p>
        <h1 className="mt-1 font-editorial text-3xl font-bold text-espresso">Item Recovery</h1>
        <p className="mt-1 text-sm text-walnut/85">
          Once the original finder approves your ownership proof, generate your single-use pickup
          code here and present it to the finder for secure handover.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-800/30 bg-red-900/10 p-3.5 text-sm text-red-950">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rx-card rounded-2xl p-6 text-sm text-walnut">Loading recovery status...</div>
      ) : approvedOrRecovered.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="No approved recoveries yet"
          description="Pickup codes are only issued after the original finder approves your ownership claim."
        />
      ) : (
        <div className="space-y-4">
          {approvedOrRecovered.map((c) => {
            const issued = issuedCodes[c.foundReportId];
            return (
              <EditorialCard key={c.id} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <StatusBadge value={c.custodyState} />
                    <h2 className="mt-2 font-editorial text-2xl font-bold text-espresso">
                      {c.lostReport?.title || c.foundOverview}
                    </h2>
                  </div>
                  {c.status === 'RECOVERED' && (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-900/10 px-3 py-1.5 text-xs font-bold text-emerald-900">
                      <CheckCircle2 className="h-4 w-4" /> Handover Completed
                    </span>
                  )}
                </div>

                {c.isApprovedForPickup && !issued && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amberburn/35 bg-champagne/25 p-4">
                    <p className="text-sm text-espresso">
                      Your ownership claim is approved. Generate your one-time pickup code now.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleIssue(c.foundReportId)}
                      className="rx-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold"
                    >
                      <KeyRound className="h-4 w-4" /> Issue One-Time Code
                    </button>
                  </div>
                )}

                {issued && (
                  <div
                    className="rounded-2xl p-6 text-espresso shadow-editorial"
                    style={{ background: 'linear-gradient(135deg,#F4D9A0,#C8792C)' }}
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold uppercase tracking-[0.2em]">
                        One-Time Pickup Code (Shown Once)
                      </p>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(issued.pickupCode)}
                        className="inline-flex items-center gap-1 rounded-lg bg-ivory/80 px-2.5 py-1 text-xs font-semibold text-espresso"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </button>
                    </div>
                    <p className="mt-3 font-mono text-3xl font-extrabold tracking-[0.22em]">
                      {issued.pickupCode}
                    </p>
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-medium">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Expires {formatIST(issued.expiresAt)} · Never stored in plaintext on server.
                    </p>
                  </div>
                )}
              </EditorialCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
