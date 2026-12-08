import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  AlertTriangle,
  Bell,
  CheckCircle2,
  FilePlus2,
  FolderSearch,
  HelpCircle,
  KeyRound,
  PackageCheck,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { api, formatIST } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { usePolling } from '../hooks/usePolling.js';
import {
  EditorialCard,
  EmptyState,
  PrivateMediaImage,
  StatusBadge,
} from '../components/ui/Primitives.jsx';

export default function Dashboard() {
  const { user } = useAuth();
  const [investigations, setInvestigations] = useState([]);
  const [reports, setReports] = useState([]);
  const [finderQuestions, setFinderQuestions] = useState([]);
  const [incomingFoundReports, setIncomingFoundReports] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [answerDrafts, setAnswerDrafts] = useState({});
  const [reviewMessages, setReviewMessages] = useState({});
  const [handoverCodes, setHandoverCodes] = useState({});
  const [activeReview, setActiveReview] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [invData, repData, fqData, notifData, incomingData] = await Promise.all([
        api.myInvestigations(),
        api.myReports(),
        api.finderQuestions(),
        api.getNotifications(),
        api.incomingClaims(),
      ]);
      setInvestigations(invData.investigations || []);
      setReports(repData.reports || []);
      setFinderQuestions(fqData.questions || []);
      setIncomingFoundReports(incomingData.foundReports || []);
      setNotifications((notifData.notifications || []).slice(0, 5));
      setError('');
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  usePolling(loadAll, 4500, true);

  const handleFinderAnswer = async (q) => {
    const answer = (answerDrafts[q.questionId] || '').trim();
    if (!answer) return;
    await api.submitAnswer(q.investigationId, { questionId: q.questionId, answer });
    setAnswerDrafts((prev) => ({ ...prev, [q.questionId]: '' }));
    loadAll();
  };

  const handleClaimReview = async (item, decision) => {
    const message = (reviewMessages[item.id] || '').trim();
    if (decision !== 'APPROVE' && message.length < 5) {
      setError('Add a short reason or evidence request (at least 5 characters).');
      return;
    }
    setActiveReview(item.id);
    setError('');
    try {
      await api.reviewClaim(item.id, {
        decision,
        message,
        expectedVersion: item.custodyVersion,
      });
      setReviewMessages((previous) => ({ ...previous, [item.id]: '' }));
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setActiveReview('');
    }
  };

  const handleFinderHandover = async (foundReport, approvedClaim) => {
    const pickupCode = (handoverCodes[foundReport.id] || '').trim();
    if (!pickupCode) return;
    setActiveReview(`handover:${foundReport.id}`);
    setError('');
    try {
      await api.redeemPickupCode(foundReport.id, {
        claimantId: approvedClaim.claimant.id,
        pickupCode,
        expectedVersion: foundReport.custodyVersion,
      });
      setHandoverCodes((previous) => ({ ...previous, [foundReport.id]: '' }));
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setActiveReview('');
    }
  };

  const foundReports = reports.filter((r) => r.type === 'FOUND');

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amberburn">
            Investigation Desk
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-bold text-espresso sm:text-4xl">
            Welcome back, {user?.name?.split(' ')[0]}
          </h1>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2 text-xs font-semibold text-walnut hover:bg-champagne/40"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <Link
            to="/report?type=LOST"
            className="rx-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
          >
            <FilePlus2 className="h-4 w-4" /> New Lost / Found Report
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-800/30 bg-red-900/10 p-4 text-sm text-red-950">
          {error}
        </div>
      )}

      {/* Finder pending questions (only visible to the finder of that found report) */}
      {finderQuestions.filter((q) => q.status === 'PENDING').length > 0 && (
        <EditorialCard className="border-amberburn/40 bg-champagne/25">
          <div className="flex items-center gap-2 text-amberburn">
            <HelpCircle className="h-5 w-5" />
            <h2 className="font-editorial text-xl font-bold text-espresso">
              Private Finder Evidence Requests
            </h2>
          </div>
          <p className="mt-1 text-sm text-walnut">
            The Investigation Agent requests one private detail about an item you found. Your answer
            is stored securely and never shown to claimants.
          </p>
          <div className="mt-4 space-y-3">
            {finderQuestions
              .filter((q) => q.status === 'PENDING')
              .map((q) => (
                <div key={q.questionId} className="rounded-xl border border-walnut/20 bg-ivory p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-amberburn">
                    {q.reportTitle}
                  </p>
                  <p className="mt-1 text-sm font-medium text-espresso">{q.promptText}</p>
                  <div className="mt-3 flex gap-2">
                    <input
                      type="text"
                      value={answerDrafts[q.questionId] || ''}
                      onChange={(e) =>
                        setAnswerDrafts((p) => ({ ...p, [q.questionId]: e.target.value }))
                      }
                      placeholder="Enter non-public physical observation..."
                      className="flex-1 rounded-xl border border-walnut/25 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleFinderAnswer(q)}
                      className="rx-btn-primary rounded-xl px-4 py-2 text-xs font-semibold"
                    >
                      Submit Evidence
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </EditorialCard>
      )}

      {incomingFoundReports.length > 0 && (
        <EditorialCard className="border-amberburn/40 bg-champagne/20">
          <div className="flex items-center gap-2 text-amberburn">
            <PackageCheck className="h-5 w-5" />
            <h2 className="font-editorial text-xl font-bold text-espresso">Incoming Claims</h2>
          </div>
          <p className="mt-1 text-sm text-walnut">
            Review ownership evidence for items you found. Claimant contact information is not
            shared. Unresolved claims cannot be approved or recovered.
          </p>
          <div className="mt-4 space-y-4">
            {incomingFoundReports.map(({ foundReport, claims: incomingClaims }) => {
              const approvedClaim = incomingClaims.find(
                (claim) => claim.id === foundReport.approvedClaimId
              );
              return (
                <div key={foundReport.id} className="rounded-2xl border border-walnut/20 bg-ivory p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-amberburn">
                        {foundReport.category} · {foundReport.location}
                      </p>
                      <h3 className="mt-1 font-editorial text-lg font-bold text-espresso">
                        {foundReport.title}
                      </h3>
                    </div>
                    <StatusBadge value={foundReport.custodyState} />
                  </div>

                  <div className="mt-3 space-y-3">
                    {incomingClaims.map((claim) => {
                      const decided = ['APPROVED', 'REJECTED', 'RECOVERED'].includes(claim.status);
                      const contradictions = (claim.evidenceAssessment?.items || []).filter(
                        (item) => item.verdict === 'CONTRADICTED'
                      );
                      return (
                        <div key={claim.id} className="rounded-xl border border-walnut/15 bg-champagne/10 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-espresso">
                                {claim.claimant.name}
                                {claim.lostItem?.title ? ` · ${claim.lostItem.title}` : ''}
                              </p>
                              <p className="text-[11px] text-walnut/75">
                                Submitted {formatIST(claim.submittedAt)}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              <StatusBadge value={claim.status} />
                              <StatusBadge value={claim.evidenceAssessment?.overallStatus} />
                            </div>
                          </div>

                          <p className="mt-2 text-xs leading-relaxed text-espresso/90">
                            <strong>Claim details:</strong>{' '}
                            {claim.submittedEvidence?.distinguishingDetails || 'No details provided'}
                          </p>
                          {claim.submittedEvidence?.serialHint && (
                            <p className="mt-1 text-xs text-espresso/90">
                              <strong>Serial/tag fragment:</strong> {claim.submittedEvidence.serialHint}
                            </p>
                          )}
                          {claim.submittedEvidence?.receiptNote && (
                            <p className="mt-1 text-xs text-espresso/90">
                              <strong>Receipt note:</strong> {claim.submittedEvidence.receiptNote}
                            </p>
                          )}
                          {(claim.submittedEvidence?.answers || []).length > 0 && (
                            <div className="mt-2 space-y-1 text-xs text-espresso/90">
                              <strong>Verification answers</strong>
                              {claim.submittedEvidence.answers.map((answer, index) => (
                                <p key={`${answer.featureKey}-${index}`}>
                                  {answer.featureKey}: {answer.answer}
                                </p>
                              ))}
                            </div>
                          )}
                          <div className="mt-2 rounded-lg bg-ivory/80 p-2.5 text-xs text-walnut">
                            <p>
                              <strong>AI assessment:</strong>{' '}
                              {claim.evidenceAssessment?.summary || 'Assessment unavailable'}
                            </p>
                            <p className="mt-1">
                              <strong>Arbitration:</strong>{' '}
                              {claim.evidenceAssessment?.arbitrationRecommendation || 'REVIEW'}
                              {claim.evidenceAssessment?.modelOrSource
                                ? ` · ${claim.evidenceAssessment.modelOrSource}`
                                : ''}
                            </p>
                          </div>
                          {contradictions.length > 0 && (
                            <div className="mt-2 flex gap-2 rounded-lg border border-red-800/20 bg-red-900/5 p-2.5 text-xs text-red-950">
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                              <div>
                                <strong>Contradictions</strong>
                                {contradictions.map((item, index) => (
                                  <p key={`${item.claimField}-${index}`}>{item.safeNote}</p>
                                ))}
                              </div>
                            </div>
                          )}
                          {claim.finderReviewMessage && (
                            <p className="mt-2 rounded-lg border border-amberburn/20 bg-champagne/25 p-2.5 text-xs text-walnut">
                              <strong>Previous review note:</strong> {claim.finderReviewMessage}
                            </p>
                          )}

                          {!decided && foundReport.custodyState !== 'AUTHORIZED' && (
                            <div className="mt-3 space-y-2 border-t border-walnut/10 pt-3">
                              <textarea
                                value={reviewMessages[claim.id] || ''}
                                onChange={(event) =>
                                  setReviewMessages((previous) => ({
                                    ...previous,
                                    [claim.id]: event.target.value,
                                  }))
                                }
                                rows={2}
                                maxLength={500}
                                placeholder="Reason for rejection or what additional evidence is needed"
                                className="w-full rounded-lg border border-walnut/20 bg-ivory px-3 py-2 text-xs text-espresso focus:border-amberburn focus:outline-none"
                              />
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={!claim.canApprove || activeReview === claim.id}
                                  onClick={() => handleClaimReview(claim, 'APPROVE')}
                                  className="rx-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
                                  title={!claim.canApprove ? 'Evidence is unresolved; request more evidence first.' : ''}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve Claim
                                </button>
                                <button
                                  type="button"
                                  disabled={activeReview === claim.id}
                                  onClick={() => handleClaimReview(claim, 'REJECT')}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-800/25 px-3 py-2 text-xs font-semibold text-red-900 disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" /> Reject Claim
                                </button>
                                <button
                                  type="button"
                                  disabled={activeReview === claim.id}
                                  onClick={() => handleClaimReview(claim, 'REQUEST_EVIDENCE')}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-walnut/20 px-3 py-2 text-xs font-semibold text-walnut disabled:opacity-50"
                                >
                                  <HelpCircle className="h-3.5 w-3.5" /> Request More Evidence
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {approvedClaim && foundReport.custodyState === 'AUTHORIZED' && (
                    <div className="mt-3 rounded-xl border border-emerald-800/25 bg-emerald-900/5 p-3">
                      <p className="text-sm font-semibold text-espresso">
                        Secure handover for {approvedClaim.claimant.name}
                      </p>
                      <p className="mt-1 text-xs text-walnut">
                        Ask the approved claimant to show their one-time code, then redeem it here.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input
                          value={handoverCodes[foundReport.id] || ''}
                          onChange={(event) =>
                            setHandoverCodes((previous) => ({
                              ...previous,
                              [foundReport.id]: event.target.value,
                            }))
                          }
                          placeholder="One-time pickup code"
                          className="min-w-52 flex-1 rounded-lg border border-walnut/20 bg-ivory px-3 py-2 text-xs uppercase tracking-wider"
                        />
                        <button
                          type="button"
                          disabled={activeReview === `handover:${foundReport.id}`}
                          onClick={() => handleFinderHandover(foundReport, approvedClaim)}
                          className="rx-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Verify Handover
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </EditorialCard>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Active Investigations */}
        <div className="space-y-4 lg:col-span-8">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-2xl font-bold text-espresso">
              Your Lost Item Investigations
            </h2>
            <span className="text-xs font-semibold text-walnut/80">
              {investigations.length} case(s)
            </span>
          </div>

          {loading ? (
            <div className="rx-card rounded-2xl p-8 text-sm text-walnut">Loading cases...</div>
          ) : investigations.length === 0 ? (
            <EmptyState
              icon={FolderSearch}
              title="No active lost investigations"
              description="Report a lost item with partial clues or a photo, and RECLAIM X will autonomously search, critique, and investigate candidates."
              action={
                <Link
                  to="/report?type=LOST"
                  className="rx-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
                >
                  Report Lost Item
                </Link>
              }
            />
          ) : (
            <div className="grid gap-4">
              {investigations.map((inv, idx) => {
                const pendingCount = (inv.pendingQuestions || []).filter(
                  (q) => q.status === 'PENDING'
                ).length;
                return (
                  <EditorialCard key={inv._id} delay={idx * 0.04}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge value={inv.status} />
                          {pendingCount > 0 && (
                            <span className="rounded-full bg-amberburn px-2.5 py-0.5 text-[11px] font-bold text-ivory">
                              {pendingCount} Question Pending
                            </span>
                          )}
                          {inv.lostReport?.analysisStatus?.status === 'FAILED' && (
                            <StatusBadge value="FAILED" />
                          )}
                        </div>
                        <h3 className="mt-2 font-editorial text-xl font-bold text-espresso">
                          {inv.lostReport?.title || 'Lost Item Case'}
                        </h3>
                        <p className="mt-1 text-xs text-walnut/80">
                          {inv.lostReport?.location} · Occurred {formatIST(inv.lostReport?.occurredAt)}
                        </p>
                      </div>
                      <Link
                        to={`/investigations/${inv._id}`}
                        className="rx-btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
                      >
                        Open Case File <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>

                    <p className="mt-3 line-clamp-2 text-sm text-walnut">
                      {inv.lostReport?.description}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-walnut/10 pt-3 text-xs text-walnut/85">
                      <span>
                        Candidates identified:{' '}
                        <strong className="text-espresso">
                          {(inv.candidateMatches || []).length}
                        </strong>
                      </span>
                      <span>Revision #{inv.evidenceRevision}</span>
                    </div>
                  </EditorialCard>
                );
              })}
            </div>
          )}

          {/* Found items logged by user */}
          <div className="pt-4">
            <h2 className="mb-3 font-editorial text-2xl font-bold text-espresso">
              Found Items You Logged
            </h2>
            {foundReports.length === 0 ? (
              <div className="rounded-2xl border border-walnut/15 bg-champagne/15 p-5 text-sm text-walnut">
                You haven&rsquo;t logged any found items yet.
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {foundReports.map((rep) => (
                  <EditorialCard key={rep._id} className="p-5">
                    <div className="flex items-start justify-between gap-2">
                      <StatusBadge value={rep.custody?.state || rep.state} />
                      <span className="text-[11px] uppercase tracking-wider text-walnut/75">
                        {rep.category}
                      </span>
                    </div>
                    <h3 className="mt-2 font-editorial text-lg font-bold text-espresso">
                      {rep.title}
                    </h3>
                    <p className="mt-1 text-xs text-walnut/80">
                      {rep.location} · {formatIST(rep.occurredAt)}
                    </p>
                    {rep.imageRefs?.[0] && (
                      <div className="mt-3">
                        <PrivateMediaImage
                          mediaId={rep.imageRefs[0].mediaId}
                          alt={rep.title}
                          className="h-32 w-full"
                        />
                      </div>
                    )}
                    <div className="mt-3 flex items-center justify-between text-xs text-walnut">
                      <span>Claims: {rep.custody?.claimantCount || 0}</span>
                      <span>AI: {rep.analysisStatus?.status}</span>
                    </div>
                  </EditorialCard>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Notifications & Quick Actions Sidebar */}
        <div className="space-y-5 lg:col-span-4">
          <EditorialCard>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-amberburn" />
                <h2 className="font-editorial text-lg font-bold text-espresso">Recent Alerts</h2>
              </div>
              <Link to="/notifications" className="text-xs font-semibold text-amberburn hover:underline">
                View all
              </Link>
            </div>
            <div className="mt-4 space-y-3">
              {notifications.length === 0 ? (
                <p className="text-xs text-walnut/75">No notifications yet.</p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n._id}
                    className={`rounded-xl border p-3 text-xs ${
                      n.readAt
                        ? 'border-walnut/10 bg-ivory/60 text-walnut/80'
                        : 'border-amberburn/35 bg-champagne/30 text-espresso'
                    }`}
                  >
                    <p className="font-medium leading-relaxed">{n.safeMessage}</p>
                    <p className="mt-1 text-[10px] text-walnut/70">{formatIST(n.createdAt)}</p>
                  </div>
                ))
              )}
            </div>
          </EditorialCard>

          <EditorialCard className="bg-walnut text-ivory">
            <div className="flex items-center gap-2 text-champagne">
              <PackageCheck className="h-5 w-5" />
              <h2 className="font-editorial text-lg font-bold">Custody Guarantee</h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ivory/85">
              Private verification notes and uploaded item photos are never exposed to other
              claimants. Original finders review ownership claims and verify one-time pickup codes
              at handover.
            </p>
          </EditorialCard>
        </div>
      </div>
    </div>
  );
}
