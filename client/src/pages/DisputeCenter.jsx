import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Scale } from 'lucide-react';
import { api, formatIST } from '../services/api.js';
import {
  EditorialCard,
  EmptyState,
  PrivateMediaImage,
  StatusBadge,
} from '../components/ui/Primitives.jsx';

export default function DisputeCenter() {
  const [disputes, setDisputes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState({ type: '', text: '' });

  const loadDisputes = useCallback(async () => {
    try {
      const data = await api.adminDisputes();
      setDisputes(data.disputes || []);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDisputes();
  }, [loadDisputes]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amberburn">
            Staff Custody &amp; Arbitration
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-bold text-espresso">
            Custody Oversight
          </h1>
          <p className="mt-1 text-sm text-walnut/85">
            The original finder reviews claims and completes handovers. This page is read-only.
          </p>
        </div>
        <button
          type="button"
          onClick={loadDisputes}
          className="inline-flex items-center gap-1.5 rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2 text-xs font-semibold text-walnut hover:bg-champagne/40"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Canonical State
        </button>
      </div>

      {banner.text && (
        <div
          className={`rounded-xl border p-4 text-sm ${
            banner.type === 'error'
              ? 'border-red-800/30 bg-red-900/10 text-red-950'
              : 'border-emerald-800/30 bg-emerald-900/10 text-emerald-950'
          }`}
        >
          {banner.text}
        </div>
      )}

      {loading ? (
        <div className="rx-card rounded-2xl p-8 text-sm text-walnut">Loading custody disputes...</div>
      ) : disputes.length === 0 ? (
        <EmptyState
          icon={Scale}
          title="No active claims or disputes"
          description="Items with submitted ownership claims appear here for side-by-side staff evidence verification."
        />
      ) : (
        <div className="space-y-8">
          {disputes.map((item) => {
            const f = item.foundReport;
            const custody = f.custody;
            const isLockedOrRecovered = custody.state === 'RECOVERED';

            return (
              <EditorialCard key={f.id} className="space-y-6">
                {/* Found Item Master Evidence */}
                <div className="grid gap-5 border-b border-walnut/15 pb-5 lg:grid-cols-12">
                  <div className="space-y-2 lg:col-span-8">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge value={custody.state} />
                      <span className="rounded-full border border-walnut/20 px-2.5 py-0.5 text-[11px] font-semibold text-walnut">
                        Custody v{custody.version}
                      </span>
                      <span className="text-xs text-walnut">
                        {item.claims.length} Claim(s) · Finder: {f.finder?.name}
                      </span>
                    </div>
                    <h2 className="font-editorial text-2xl font-bold text-espresso">{f.title}</h2>
                    <p className="text-sm text-walnut">{f.description}</p>

                    <div className="mt-3 rounded-xl border border-walnut/25 bg-walnut/5 p-3.5 text-xs">
                      <p className="font-bold uppercase tracking-wider text-espresso">
                        Independent Private Finder Evidence (Staff-Only)
                      </p>
                      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        <p>
                          <strong>Hidden Marks:</strong>{' '}
                          {f.privateEvidence?.hiddenMarks || 'None logged'}
                        </p>
                        <p>
                          <strong>Serial Hint:</strong>{' '}
                          {f.privateEvidence?.serialOrIdentifierHint || 'None logged'}
                        </p>
                        <p className="sm:col-span-2">
                          <strong>Finder Secret Notes:</strong>{' '}
                          {f.privateEvidence?.finderSecretNotes || 'None logged'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-4">
                    {f.imageRefs?.[0] ? (
                      <PrivateMediaImage
                        mediaId={f.imageRefs[0].mediaId}
                        alt={f.title}
                        className="h-44 w-full border border-walnut/20"
                      />
                    ) : (
                      <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-walnut/20 bg-champagne/15 text-xs text-walnut">
                        No photo attached
                      </div>
                    )}
                  </div>
                </div>

                {/* Arbitration Agent Advisory */}
                <div className="rounded-xl border border-amberburn/35 bg-champagne/25 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold uppercase tracking-wider text-espresso">
                      Arbitration Agent Recommendation: {item.arbitration?.recommendation}
                    </span>
                    <span className="text-walnut/80">
                      Source: {item.arbitration?.modelOrSource}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-espresso">{item.arbitration?.safeSummary}</p>
                </div>

                {/* Side-by-side Competing Claims */}
                <div className="grid gap-4 md:grid-cols-2">
                  {item.claims.map((c, idx) => {
                    const isApproved = custody.approvedClaimId === c.id;
                    return (
                      <div
                        key={c.id}
                        className={`rounded-2xl border p-4 ${
                          isApproved
                            ? 'border-emerald-700/40 bg-emerald-900/5'
                            : 'border-walnut/20 bg-ivory'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-editorial text-lg font-bold text-espresso">
                              Claimant {idx + 1}: {c.claimant?.name}
                            </p>
                            <p className="text-[11px] text-walnut/75">{c.claimant?.email}</p>
                          </div>
                          <div className="flex gap-1.5">
                            <StatusBadge value={c.canonicalStatus} />
                            {c.evidenceAssessment?.overallStatus && (
                              <StatusBadge value={c.evidenceAssessment.overallStatus} />
                            )}
                          </div>
                        </div>

                        <div className="mt-3 space-y-1.5 text-xs text-espresso/90">
                          <p>
                            <strong>Submitted Details:</strong>{' '}
                            {c.submittedEvidence?.distinguishingDetails}
                          </p>
                          <p>
                            <strong>Serial Hint:</strong>{' '}
                            {c.submittedEvidence?.serialHint || '—'}
                          </p>
                          <p>
                            <strong>Receipt Note:</strong>{' '}
                            {c.submittedEvidence?.receiptNote || '—'}
                          </p>
                        </div>

                        {c.evidenceAssessment?.items?.length > 0 && (
                          <div className="mt-3 space-y-1 border-t border-walnut/10 pt-2.5 text-[11px]">
                            {c.evidenceAssessment.items.map((it, i) => (
                              <div key={i} className="flex items-start justify-between gap-2">
                                <span className="text-walnut">{it.safeNote}</span>
                                <StatusBadge value={it.verdict} className="shrink-0 text-[9px]" />
                              </div>
                            ))}
                          </div>
                        )}

                      </div>
                    );
                  })}
                </div>

                {!isLockedOrRecovered && (
                  <p className="rounded-xl border border-walnut/15 bg-champagne/15 p-3 text-xs text-walnut">
                    The finder for this report receives claims and makes the ownership decision.
                  </p>
                )}
              </EditorialCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
