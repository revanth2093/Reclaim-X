import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Compass,
  Eye,
  FileSearch,
  KeyRound,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';

const INNOVATIONS = [
  {
    icon: Compass,
    title: 'Autonomous Adaptive Investigation',
    desc: 'Bounded multi-agent loop evaluates candidate uncertainty and asks non-leading, entropy-maximizing questions instead of guessing.',
  },
  {
    icon: Eye,
    title: 'Evidence-Based Contradiction Detection',
    desc: 'Critic & Vision agents separate observed facts from user claims and surface hard mismatches rather than burying them in averages.',
  },
  {
    icon: Scale,
    title: 'Multi-Claim Ownership Arbitration',
    desc: 'When claims compete or proof is ambiguous, custody locks automatically and the original finder reviews the evidence.',
  },
  {
    icon: FileSearch,
    title: 'Persistent Investigation Memory',
    desc: 'Durable MongoDB revisions resume smoothly whenever new found reports or clarifying evidence arrive in any order.',
  },
  {
    icon: KeyRound,
    title: 'Atomic Single-Use Recovery',
    desc: 'Version-guarded custody state and HMAC-digested pickup codes prevent duplicate handovers and stale approvals.',
  },
];

export default function Landing() {
  const { user } = useAuth();
  const [health, setHealth] = useState(null);

  useEffect(() => {
    api.health(false).then(setHealth).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-6">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl text-ivory font-editorial font-bold text-xl shadow-card"
            style={{ background: 'linear-gradient(135deg,#5B4632,#C8792C)' }}
          >
            R
          </div>
          <div>
            <span className="font-editorial text-xl font-bold text-espresso">
              RECLAIM <span className="text-amberburn">X</span>
            </span>
            <p className="text-[10px] uppercase tracking-[0.2em] text-walnut/75">
              Autonomous Lost &amp; Found Detective
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {user ? (
            <Link to="/dashboard" className="rx-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold">
              Open Case Desk
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-xl border border-walnut/25 px-4 py-2 text-sm font-semibold text-walnut hover:bg-champagne/40"
              >
                Sign In
              </Link>
              <Link
                to="/login?mode=signup"
                className="rx-btn-primary rounded-xl px-5 py-2 text-sm font-semibold"
              >
                Get Started
              </Link>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
        <section className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38 }}
            className="lg:col-span-7"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-amberburn/35 bg-champagne/45 px-3.5 py-1 text-xs font-semibold uppercase tracking-widest text-espresso">
              <Sparkles className="h-3.5 w-3.5 text-amberburn" />
              NIAT Campus Custody &amp; Investigation Suite
            </div>
            <h1 className="mt-5 font-editorial text-4xl font-bold leading-[1.08] text-espresso sm:text-6xl">
              Don&rsquo;t search.{' '}
              <span className="italic text-amberburn">Let AI investigate.</span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-walnut sm:text-lg">
              RECLAIM X replaces noisy lost-and-found boards with a forensic multi-agent detective.
              Upload photos or incomplete clues, verify ownership privately without leaking secret
              details, and resolve competing claims through finder-led evidence review.
            </p>

            <div className="mt-8 flex flex-wrap gap-3.5">
              <Link
                to={user ? '/report?type=LOST' : '/login'}
                className="rx-btn-primary inline-flex items-center gap-2 rounded-xl px-6 py-3.5 text-sm font-semibold"
              >
                Report Lost Item <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to={user ? '/report?type=FOUND' : '/login'}
                className="rx-btn-gold inline-flex items-center gap-2 rounded-xl px-6 py-3.5 text-sm"
              >
                Log Found Item
              </Link>
            </div>

            {health && (
              <div className="mt-7 flex flex-wrap items-center gap-4 text-xs text-walnut/85">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      health.db?.connected ? 'bg-emerald-700' : 'bg-red-700'
                    }`}
                  />
                  Database: {health.db?.mode || 'offline'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      health.ai?.verified
                        ? 'bg-emerald-700'
                        : health.ai?.configured
                        ? 'bg-amberburn'
                        : 'bg-walnut/40'
                    }`}
                  />
                  Gemini Vision:{' '}
                  {health.ai?.verified
                    ? `Live (${health.ai.model})`
                    : health.ai?.configured
                    ? 'Configured (awaiting probe)'
                    : 'Not configured (deterministic baseline active)'}
                </span>
              </div>
            )}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.08 }}
            className="lg:col-span-5"
          >
            <div
              className="rounded-3xl p-6 text-ivory shadow-editorial"
              style={{ background: 'linear-gradient(135deg,#5B4632,#C8792C)' }}
            >
              <div className="flex items-center justify-between border-b border-ivory/20 pb-4">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.2em] text-champagne">
                    Forensic Workflow
                  </p>
                  <h2 className="mt-1 font-editorial text-2xl font-semibold">
                    Zero-Leak Custody Pipeline
                  </h2>
                </div>
                <ShieldCheck className="h-7 w-7 text-champagne" />
              </div>
              <ol className="mt-5 space-y-3.5 text-sm text-ivory/95">
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-champagne text-xs font-bold text-espresso">
                    1
                  </span>
                  <span>
                    <strong>Vision &amp; Provenance:</strong> Extracts visible attributes &amp;
                    explicitly marks unknown fields.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-champagne text-xs font-bold text-espresso">
                    2
                  </span>
                  <span>
                    <strong>Critic &amp; Entropy Questioning:</strong> Surfaces contradictions and
                    asks open-ended separating questions.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-champagne text-xs font-bold text-espresso">
                    3
                  </span>
                  <span>
                    <strong>Dispute &amp; Finder Review:</strong> Competing claims lock custody
                    until evidence supports a clear ownership decision.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-champagne text-xs font-bold text-espresso">
                    4
                  </span>
                  <span>
                    <strong>Single-Use Pickup Code:</strong> HMAC-protected atomic handover closes
                    only the verified owner&rsquo;s case.
                  </span>
                </li>
              </ol>
            </div>
          </motion.div>
        </section>

        <section className="mt-16">
          <div className="mb-6 flex items-end justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amberburn">
                Signature Architecture
              </p>
              <h2 className="mt-1 font-editorial text-3xl font-bold text-espresso">
                Built for uncertainty, privacy, and custody integrity
              </h2>
            </div>
          </div>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {INNOVATIONS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.title}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, delay: 0.05 * idx }}
                  className={`rx-card rounded-2xl p-6 ${idx === 0 ? 'lg:col-span-2' : ''}`}
                >
                  <div
                    className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl text-espresso"
                    style={{ background: 'linear-gradient(135deg,#F4D9A0,#C8792C)' }}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-editorial text-xl font-semibold text-espresso">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-walnut/90">{item.desc}</p>
                </motion.div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
