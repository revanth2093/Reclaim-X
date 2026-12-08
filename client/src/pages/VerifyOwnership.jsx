import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { api, formatIST } from '../services/api.js';
import { EditorialCard, StatusBadge } from '../components/ui/Primitives.jsx';

export default function VerifyOwnership() {
  const [params] = useSearchParams();
  const [foundReportId, setFoundReportId] = useState(params.get('foundReportId') || '');
  const [lostReportId, setLostReportId] = useState(params.get('lostReportId') || '');
  const [distinguishingDetails, setDistinguishingDetails] = useState('');
  const [serialHint, setSerialHint] = useState('');
  const [receiptNote, setReceiptNote] = useState('');

  const [claims, setClaims] = useState([]);
  const [candidateOptions, setCandidateOptions] = useState([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [cData, invData] = await Promise.all([api.myClaims(), api.myInvestigations()]);
      setClaims(cData.claims || []);
      const opts = [];
      for (const inv of invData.investigations || []) {
        for (const cand of inv.candidateMatches || []) {
          opts.push({
            foundReportId: cand.foundReportId,
            lostReportId: inv.lostReportId,
            label: `${cand.alias} for "${inv.lostReport?.title}" (${Math.round(cand.score * 100)}%)`,
          });
        }
      }
      setCandidateOptions(opts);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const res = await api.submitClaim({
        foundReportId: foundReportId.trim(),
        lostReportId: lostReportId.trim() || null,
        distinguishingDetails,
        serialHint,
        receiptNote,
      });
      setSuccess(
        `Private claim submitted (Custody state: ${res.custodyState}, Arbitration: ${res.arbitrationRecommendation}).`
      );
      setDistinguishingDetails('');
      setSerialHint('');
      setReceiptNote('');
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddEvidence = (claim) => {
    setFoundReportId(claim.foundReportId);
    setLostReportId(claim.lostReport?._id || '');
    setDistinguishingDetails(claim.submittedEvidence?.distinguishingDetails || '');
    setSerialHint(claim.submittedEvidence?.serialHint || '');
    setReceiptNote(claim.submittedEvidence?.receiptNote || '');
    setError('');
    setSuccess('Update the evidence below and resubmit it to the finder.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amberburn">
          Private Verification &amp; Claims
        </p>
        <h1 className="mt-1 font-editorial text-3xl font-bold text-espresso">
          Submit Ownership Proof
        </h1>
        <p className="mt-1 text-sm text-walnut/85">
          Your evidence is compared independently against the finder&rsquo;s private notes. The
          original finder reviews claims, and competing claims keep custody locked until evidence
          resolves the dispute.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <EditorialCard className="lg:col-span-6">
          <div className="mb-4 flex items-center gap-2 text-espresso">
            <Lock className="h-5 w-5 text-amberburn" />
            <h2 className="font-editorial text-xl font-bold">Private Claim Form</h2>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-red-800/30 bg-red-900/10 p-3 text-sm text-red-950">
              {error}
            </div>
          )}
          {success && (
            <div className="mb-4 rounded-xl border border-emerald-800/30 bg-emerald-900/10 p-3 text-sm text-emerald-950">
              {success}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {candidateOptions.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                  Quick Select from Your Investigation Candidates
                </label>
                <select
                  value={foundReportId}
                  onChange={(e) => {
                    const selected = candidateOptions.find(
                      (o) => o.foundReportId === e.target.value
                    );
                    setFoundReportId(e.target.value);
                    if (selected) setLostReportId(selected.lostReportId);
                  }}
                  className="w-full rounded-xl border border-walnut/25 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
                >
                  <option value="">-- Choose candidate or paste Found Report ID below --</option>
                  {candidateOptions.map((o) => (
                    <option key={`${o.foundReportId}-${o.lostReportId}`} value={o.foundReportId}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Found Report ID *
              </label>
              <input
                type="text"
                required
                value={foundReportId}
                onChange={(e) => setFoundReportId(e.target.value)}
                placeholder="Found report ObjectId"
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Distinguishing Private Proof *
              </label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={distinguishingDetails}
                onChange={(e) => setDistinguishingDetails(e.target.value)}
                placeholder="Describe non-public marks, inside stickers, engravings, or unique contents..."
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                  Serial / Tag Fragment
                </label>
                <input
                  type="text"
                  value={serialHint}
                  onChange={(e) => setSerialHint(e.target.value)}
                  placeholder="e.g. 8841-NX"
                  className="w-full rounded-xl border border-walnut/25 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                  Receipt / Order Reference
                </label>
                <input
                  type="text"
                  value={receiptNote}
                  onChange={(e) => setReceiptNote(e.target.value)}
                  placeholder="Order date or store note"
                  className="w-full rounded-xl border border-walnut/25 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="rx-btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting ? 'Verifying & Locking Custody...' : 'Submit Private Claim'}
            </button>
          </form>
        </EditorialCard>

        {/* My Claims List */}
        <div className="space-y-4 lg:col-span-6">
          <h2 className="font-editorial text-2xl font-bold text-espresso">Your Submitted Claims</h2>
          {claims.length === 0 ? (
            <EditorialCard className="text-sm text-walnut">
              You have not submitted any ownership claims yet.
            </EditorialCard>
          ) : (
            claims.map((c) => (
              <EditorialCard key={c.id} className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge value={c.status} />
                    {c.evidenceAssessment?.overallStatus && (
                      <StatusBadge value={c.evidenceAssessment.overallStatus} />
                    )}
                  </div>
                  <span className="text-xs text-walnut/75">Rev #{c.evidenceRevision}</span>
                </div>
                <p className="font-editorial text-lg font-bold text-espresso">
                  {c.lostReport?.title || c.foundOverview}
                </p>
                <p className="text-xs text-walnut">
                  Custody state: <strong className="text-espresso">{c.custodyState}</strong> ·
                  Updated {formatIST(c.updatedAt)}
                </p>
                {c.evidenceAssessment?.summary && (
                  <p className="rounded-xl bg-champagne/20 p-3 text-xs text-espresso/90">
                    {c.evidenceAssessment.summary}
                  </p>
                )}
                {c.finderReviewMessage && (
                  <p className="rounded-xl border border-amberburn/25 bg-champagne/25 p-3 text-xs text-espresso/90">
                    <strong>Finder review:</strong> {c.finderReviewMessage}
                  </p>
                )}
                {c.status === 'EVIDENCE_REQUESTED' && (
                  <button
                    type="button"
                    onClick={() => handleAddEvidence(c)}
                    className="rx-btn-primary rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    Add Requested Evidence
                  </button>
                )}
                {c.isApprovedForPickup && (
                  <Link
                    to="/recovery"
                    className="rx-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Proceed to Pickup Code
                  </Link>
                )}
              </EditorialCard>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
