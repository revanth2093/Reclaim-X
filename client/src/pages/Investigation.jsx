import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  HelpCircle,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { api, formatIST } from '../services/api.js';
import { usePolling } from '../hooks/usePolling.js';
import {
  AiBanner,
  EditorialCard,
  PrivateMediaImage,
  StatusBadge,
} from '../components/ui/Primitives.jsx';

export default function Investigation() {
  const { id } = useParams();
  const [investigation, setInvestigation] = useState(null);
  const [lostReport, setLostReport] = useState(null);
  const [events, setEvents] = useState([]);
  const [answerMap, setAnswerMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryingAi, setRetryingAi] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);

  const loadCase = useCallback(async () => {
    try {
      const [caseRes, eventRes] = await Promise.all([
        api.getInvestigation(id),
        api.getInvestigationEvents(id),
      ]);
      setInvestigation(caseRes.investigation);
      setLostReport(caseRes.lostReport);
      setEvents(eventRes.events || []);
      setError('');
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadCase();
  }, [loadCase]);

  usePolling(loadCase, 3500, Boolean(id));

  const handleAnswer = async (questionId) => {
    const answer = (answerMap[questionId] || '').trim();
    if (!answer) return;
    setSubmittingAnswer(true);
    try {
      await api.submitAnswer(id, { questionId, answer });
      setAnswerMap((p) => ({ ...p, [questionId]: '' }));
      await loadCase();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleRetryAi = async () => {
    if (!lostReport) return;
    setRetryingAi(true);
    try {
      await api.retryAnalysis(lostReport._id);
      await api.triggerInvestigationTick(id);
      await loadCase();
    } catch (err) {
      setError(err.message);
    } finally {
      setRetryingAi(false);
    }
  };

  if (loading) {
    return <div className="rx-card rounded-2xl p-8 text-sm text-walnut">Loading case file...</div>;
  }

  if (error && !investigation) {
    return (
      <div className="space-y-4">
        <Link to="/dashboard" className="inline-flex items-center gap-1.5 text-xs font-semibold text-walnut">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Case Desk
        </Link>
        <div className="rounded-2xl border border-red-800/30 bg-red-900/10 p-6 text-sm text-red-950">
          {error}
        </div>
      </div>
    );
  }

  const pendingQuestions = (investigation?.pendingQuestions || []).filter(
    (q) => q.status === 'PENDING'
  );
  const candidates = investigation?.candidateMatches || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-walnut hover:text-espresso"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Case Desk
        </Link>
        <div className="flex items-center gap-2 text-xs text-walnut/80">
          <Activity className="h-3.5 w-3.5 text-amberburn" />
          <span>Live polling every 3.5s · Evidence Rev #{investigation?.evidenceRevision}</span>
        </div>
      </div>

      {/* Case Header */}
      <EditorialCard>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge value={investigation?.status} />
              <span className="rounded-full border border-walnut/20 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-walnut">
                {lostReport?.category}
              </span>
            </div>
            <h1 className="font-editorial text-3xl font-bold text-espresso">
              {lostReport?.title}
            </h1>
            <p className="text-sm text-walnut">
              {lostReport?.location} · Reported lost around {formatIST(lostReport?.occurredAt)}
            </p>
          </div>
          {lostReport?.imageRefs?.[0] && (
            <PrivateMediaImage
              mediaId={lostReport.imageRefs[0].mediaId}
              alt={lostReport.title}
              className="h-24 w-24 border border-walnut/20"
            />
          )}
        </div>

        <p className="mt-4 text-sm leading-relaxed text-espresso/90">{lostReport?.description}</p>

        <div className="mt-4">
          <AiBanner
            analysisStatus={lostReport?.analysisStatus}
            onRetry={handleRetryAi}
            retrying={retryingAi}
          />
        </div>

        {/* Extracted / Reported Attributes */}
        <div className="mt-4 flex flex-wrap gap-2">
          {['brand', 'model', 'primaryColor', 'shape'].map((key) => {
            const val = lostReport?.publicAttributes?.[key];
            if (!val || val === 'unknown') return null;
            return (
              <span
                key={key}
                className="rounded-lg border border-walnut/15 bg-champagne/25 px-2.5 py-1 text-xs text-espresso"
              >
                <span className="font-semibold capitalize">{key}:</span> {val}
              </span>
            );
          })}
          {(lostReport?.publicAttributes?.unknownFields || []).length > 0 && (
            <span className="rounded-lg border border-dashed border-walnut/25 px-2.5 py-1 text-xs text-walnut/80">
              Unknown: {lostReport.publicAttributes.unknownFields.join(', ')}
            </span>
          )}
        </div>
      </EditorialCard>

      {error && (
        <div className="rounded-xl border border-red-800/30 bg-red-900/10 p-3 text-sm text-red-950">
          {error}
        </div>
      )}

      {/* Adaptive Investigation Question */}
      {pendingQuestions.length > 0 && (
        <EditorialCard className="border-amberburn/45 bg-champagne/25">
          <div className="flex items-center gap-2 text-amberburn">
            <HelpCircle className="h-5 w-5" />
            <h2 className="font-editorial text-xl font-bold text-espresso">
              Adaptive Investigation Question
            </h2>
          </div>
          <p className="mt-1 text-xs text-walnut">
            Selected by entropy-reduction policy to narrow remaining candidates without leaking
            private details.
          </p>
          <div className="mt-4 space-y-4">
            {pendingQuestions.map((q) => (
              <div key={q.questionId} className="rounded-xl border border-walnut/20 bg-ivory p-4">
                <p className="text-sm font-semibold text-espresso">{q.promptText}</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={answerMap[q.questionId] || ''}
                    onChange={(e) =>
                      setAnswerMap((p) => ({ ...p, [q.questionId]: e.target.value }))
                    }
                    placeholder="Type your answer based on memory..."
                    className="flex-1 rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2 text-sm focus:border-amberburn focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={submittingAnswer}
                    onClick={() => handleAnswer(q.questionId)}
                    className="rx-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold"
                  >
                    <Send className="h-3.5 w-3.5" /> Submit Evidence
                  </button>
                </div>
              </div>
            ))}
          </div>
        </EditorialCard>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Candidate Evidence Cards */}
        <div className="space-y-4 lg:col-span-7">
          <h2 className="font-editorial text-2xl font-bold text-espresso">
            Candidate Matches (Safe Aliases)
          </h2>

          {candidates.length === 0 ? (
            <EditorialCard className="bg-champagne/15 text-sm text-walnut">
              No compatible found reports matched yet. This case stays in{' '}
              <strong>WAITING_MATCH</strong> and automatically resumes if a matching found item is
              logged later.
            </EditorialCard>
          ) : (
            candidates.map((c, idx) => (
              <EditorialCard key={c.foundReportId} delay={idx * 0.05}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-editorial text-xl font-bold text-espresso">
                        {c.alias}
                      </span>
                      <span className="rounded-full bg-champagne/55 px-2.5 py-0.5 text-xs font-bold text-espresso">
                        {Math.round(c.score * 100)}% Heuristic Score
                      </span>
                      <span className="text-xs text-walnut">
                        ({Math.round(c.coverage * 100)}% coverage)
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-walnut/85">{c.safeOverview}</p>
                  </div>
                  <Link
                    to={`/verify?foundReportId=${c.foundReportId}&lostReportId=${lostReport?._id}`}
                    className="rx-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Submit Ownership Proof
                  </Link>
                </div>

                {/* Signal Breakdown */}
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ['Semantic', c.signals?.semantic],
                    ['Attributes', c.signals?.attributes],
                    ['Location', c.signals?.location],
                    ['Time', c.signals?.time],
                  ].map(([label, val]) => (
                    <div
                      key={label}
                      className="rounded-xl border border-walnut/10 bg-ivory/70 px-3 py-2 text-xs"
                    >
                      <p className="text-[10px] uppercase tracking-wider text-walnut/75">{label}</p>
                      <p className="mt-0.5 font-semibold text-espresso">
                        {val !== null && val !== undefined ? `${Math.round(val * 100)}%` : 'N/A'}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-walnut/75">
                  Semantic source: <code>{c.signals?.semanticSource || 'lexical-baseline'}</code> ·
                  Heuristic scores never establish ownership by themselves.
                </p>

                {(c.contradictions || []).length > 0 && (
                  <div className="mt-3 rounded-xl border border-red-800/25 bg-red-900/5 p-3 text-xs text-red-950">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5" /> Contradictions Flagged:
                    </p>
                    <ul className="mt-1 list-disc pl-5">
                      {c.contradictions.map((ct, i) => (
                        <li key={i}>{ct}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(c.uncertainties || []).length > 0 && (
                  <div className="mt-2 text-xs text-walnut/85">
                    <strong>Open uncertainties:</strong> {c.uncertainties.join(' · ')}
                  </div>
                )}
              </EditorialCard>
            ))
          )}
        </div>

        {/* Genuine Live Agent Activity Timeline */}
        <div className="space-y-4 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-2xl font-bold text-espresso">
              Agent Execution Log
            </h2>
            <Cpu className="h-4 w-4 text-amberburn" />
          </div>

          <EditorialCard className="space-y-4">
            {events.length === 0 ? (
              <p className="text-xs text-walnut">Waiting for orchestrator events...</p>
            ) : (
              <ol className="relative space-y-4 border-l border-walnut/20 pl-5">
                {events.map((ev, idx) => (
                  <motion.li
                    key={ev._id}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.25, delay: Math.min(idx * 0.03, 0.2) }}
                    className="relative"
                  >
                    <span className="absolute -left-[25px] top-1 flex h-3 w-3 items-center justify-center rounded-full bg-amberburn ring-4 ring-ivory" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-espresso">
                        {ev.agent} · {ev.action}
                      </span>
                      <StatusBadge value={ev.outcome} className="text-[10px]" />
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-walnut">{ev.safeSummary}</p>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-walnut/70">
                      <span>Source: {ev.modelOrSource}</span>
                      <span>{formatIST(ev.createdAt)}</span>
                    </div>
                  </motion.li>
                ))}
              </ol>
            )}
          </EditorialCard>
        </div>
      </div>
    </div>
  );
}
