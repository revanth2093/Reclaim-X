import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, Sparkles } from 'lucide-react';
import { getApiUrl, getStoredToken } from '../../services/api.js';

const STATE_STYLES = {
  OPEN: 'bg-champagne/40 text-espresso border-walnut/25',
  ANALYZING: 'bg-amberburn/15 text-walnut border-amberburn/35',
  WAITING_MATCH: 'bg-champagne/30 text-walnut border-walnut/20',
  WAITING_EVIDENCE: 'bg-amberburn/20 text-espresso border-amberburn/45',
  CANDIDATE_FOUND: 'bg-champagne/65 text-espresso border-amberburn/45',
  CLAIM_REVIEW: 'bg-walnut/10 text-walnut border-walnut/30',
  DISPUTED: 'bg-red-900/10 text-red-900 border-red-800/30',
  REVIEW: 'bg-amberburn/25 text-espresso border-amberburn/50',
  HOLD: 'bg-red-900/10 text-red-900 border-red-800/30',
  AUTHORIZED: 'bg-emerald-900/10 text-emerald-900 border-emerald-800/30',
  RECOVERED: 'bg-walnut text-ivory border-walnut',
  SUPPORTED: 'bg-emerald-900/10 text-emerald-900 border-emerald-800/30',
  CONTRADICTED: 'bg-red-900/10 text-red-900 border-red-800/30',
  INSUFFICIENT: 'bg-champagne/50 text-walnut border-walnut/30',
  FAILED: 'bg-red-900/10 text-red-900 border-red-800/30',
  COMPLETED: 'bg-emerald-900/10 text-emerald-900 border-emerald-800/30',
  SUCCESS: 'bg-emerald-900/10 text-emerald-900 border-emerald-800/30',
  ESCALATED: 'bg-amberburn/25 text-espresso border-amberburn/50',
};

export function StatusBadge({ value, className = '' }) {
  const key = String(value || 'OPEN').toUpperCase();
  const style = STATE_STYLES[key] || 'bg-champagne/30 text-espresso border-walnut/20';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase ${style} ${className}`}
    >
      {key}
    </span>
  );
}

export function EditorialCard({ children, className = '', delay = 0 }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay, ease: [0.22, 1, 0.36, 1] }}
      className={`rx-card rounded-2xl p-6 ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function PrivateMediaImage({ mediaId, alt = 'Uploaded evidence', className = '' }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = null;
    const token = getStoredToken();
    if (!mediaId || !token) return undefined;

    fetch(getApiUrl(`/media/${mediaId}`), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error('Restricted');
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) setErr(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId]);

  if (err) {
    return (
      <div className={`flex items-center justify-center rounded-xl border border-walnut/20 bg-champagne/20 p-4 text-xs text-walnut ${className}`}>
        <ShieldAlert className="mr-1.5 h-4 w-4" /> Protected image unavailable
      </div>
    );
  }
  if (!src) {
    return <div className={`animate-pulse rounded-xl bg-champagne/30 ${className}`} />;
  }
  return <img src={src} alt={alt} className={`rounded-xl object-cover ${className}`} />;
}

export function EmptyState({ icon: Icon = Sparkles, title, description, action }) {
  return (
    <div className="rounded-2xl border border-dashed border-walnut/25 bg-champagne/15 p-10 text-center">
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-champagne/50 text-walnut">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="font-editorial text-lg font-semibold text-espresso">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-walnut/85">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function AiBanner({ analysisStatus, onRetry, retrying }) {
  if (!analysisStatus) return null;
  if (analysisStatus.status === 'FAILED') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-800/25 bg-red-900/5 px-4 py-3 text-sm text-red-950">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-800" />
          <div>
            <span className="font-semibold">AI Visual Analysis Unavailable:</span>{' '}
            <span>{analysisStatus.error || 'Gemini request failed.'}</span>{' '}
            <span className="text-xs opacity-80">
              (Matching uses labeled deterministic baseline; no AI attributes fabricated.)
            </span>
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="rounded-lg border border-red-800/30 bg-ivory px-3 py-1.5 text-xs font-semibold text-red-900 hover:bg-red-900/10"
          >
            {retrying ? 'Retrying...' : 'Retry AI Analysis'}
          </button>
        )}
      </div>
    );
  }
  if (analysisStatus.status === 'PENDING') {
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-amberburn/35 bg-champagne/30 px-4 py-3 text-sm text-espresso">
        <Clock className="h-4 w-4 animate-spin text-amberburn" />
        <span>Scanning evidence and building attribute provenance...</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-xs text-walnut/80">
      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-800" />
      <span>
        Analysis complete · Source: <strong className="text-espresso">{analysisStatus.model || analysisStatus.source}</strong>
      </span>
    </div>
  );
}
