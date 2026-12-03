import React from 'react';
import { CoverTheme } from '../types/lms';

interface Props {
  theme: CoverTheme;
  cefrLevel: string;
  className?: string;
}

export const ClassCoverIllustration: React.FC<Props> = ({ theme, cefrLevel, className = 'h-28 w-full' }) => {
  if (theme === 'london') {
    return (
      <div className={`relative overflow-hidden rounded-xl bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-900 ${className}`}>
        <svg viewBox="0 0 320 140" className="w-full h-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <linearGradient id="skyLon" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="55%" stopColor="#2563eb" />
              <stop offset="100%" stopColor="#1e1b4b" />
            </linearGradient>
          </defs>
          <rect width="320" height="140" fill="url(#skyLon)" />
          <circle cx="255" cy="34" r="20" fill="#fde68a" opacity="0.28" />
          <path d="M0 105 Q80 90 160 102 T320 98 L320 140 L0 140 Z" fill="#1e293b" opacity="0.55" />
          {/* Big Ben silhouette */}
          <rect x="136" y="42" width="32" height="98" fill="#0f172a" opacity="0.88" />
          <polygon points="152,10 136,42 168,42" fill="#0f172a" opacity="0.92" />
          <circle cx="152" cy="60" r="9" fill="#fef3c7" opacity="0.95" />
          <line x1="152" y1="60" x2="152" y2="54" stroke="#0f172a" strokeWidth="1.6" />
          <line x1="152" y1="60" x2="157" y2="60" stroke="#0f172a" strokeWidth="1.6" />
          {/* Westminster bridge & buildings */}
          <rect x="168" y="80" width="90" height="60" fill="#1e1b4b" opacity="0.82" />
          <rect x="40" y="92" width="96" height="48" fill="#172554" opacity="0.75" />
          <path d="M0 124 Q80 112 160 124 T320 120 L320 140 L0 140 Z" fill="#020617" opacity="0.7" />
        </svg>
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />
        <span className="absolute top-2.5 left-2.5 text-xs font-semibold tracking-wide text-white/95 bg-slate-950/55 backdrop-blur-sm px-2 py-0.5 rounded-md">
          CEFR {cefrLevel}
        </span>
      </div>
    );
  }

  if (theme === 'liberty') {
    return (
      <div className={`relative overflow-hidden rounded-xl bg-gradient-to-br from-cyan-500 via-teal-600 to-slate-900 ${className}`}>
        <svg viewBox="0 0 320 140" className="w-full h-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <linearGradient id="skyLib" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0ea5e9" />
              <stop offset="60%" stopColor="#0d9488" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
          </defs>
          <rect width="320" height="140" fill="url(#skyLib)" />
          <circle cx="80" cy="36" r="26" fill="#e0f2fe" opacity="0.2" />
          {/* Statue of Liberty silhouette */}
          <rect x="150" y="64" width="22" height="76" rx="4" fill="#134e4a" />
          <circle cx="161" cy="54" r="8" fill="#134e4a" />
          <path d="M150 48 L145 40 M156 46 L154 36 M161 45 L161 35 M166 46 L168 36 M172 48 L177 40" stroke="#99f6e4" strokeWidth="1.5" />
          <line x1="170" y1="68" x2="188" y2="30" stroke="#134e4a" strokeWidth="4.5" strokeLinecap="round" />
          <circle cx="190" cy="24" r="5" fill="#fde047" />
          <path d="M0 116 Q110 105 220 118 T320 114 L320 140 L0 140 Z" fill="#0f172a" opacity="0.72" />
        </svg>
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />
        <span className="absolute top-2.5 left-2.5 text-xs font-semibold tracking-wide text-white/95 bg-slate-950/55 backdrop-blur-sm px-2 py-0.5 rounded-md">
          CEFR {cefrLevel}
        </span>
      </div>
    );
  }

  if (theme === 'nyc') {
    return (
      <div className={`relative overflow-hidden rounded-xl bg-gradient-to-br from-amber-500 via-orange-600 to-indigo-950 ${className}`}>
        <svg viewBox="0 0 320 140" className="w-full h-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <linearGradient id="skyNyc" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6366f1" />
              <stop offset="48%" stopColor="#f97316" />
              <stop offset="100%" stopColor="#1e1b4b" />
            </linearGradient>
          </defs>
          <rect width="320" height="140" fill="url(#skyNyc)" />
          <circle cx="160" cy="74" r="32" fill="#fed7aa" opacity="0.5" />
          {/* Skyline towers */}
          <rect x="24" y="70" width="22" height="70" fill="#0f172a" />
          <rect x="52" y="54" width="26" height="86" fill="#1e1b4b" />
          <rect x="86" y="78" width="24" height="62" fill="#0f172a" />
          <rect x="148" y="34" width="24" height="106" fill="#090d1f" />
          <polygon points="160,12 154,34 166,34" fill="#090d1f" />
          <rect x="180" y="62" width="28" height="78" fill="#1e1b4b" />
          <rect x="216" y="48" width="24" height="92" fill="#0f172a" />
          <rect x="248" y="74" width="32" height="66" fill="#1e1b4b" />
        </svg>
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />
        <span className="absolute top-2.5 left-2.5 text-xs font-semibold tracking-wide text-white/95 bg-slate-950/55 backdrop-blur-sm px-2 py-0.5 rounded-md">
          CEFR {cefrLevel}
        </span>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-xl bg-gradient-to-br from-violet-600 via-purple-700 to-slate-950 ${className}`}>
      <svg viewBox="0 0 320 140" className="w-full h-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="320" height="140" fill="#2e1065" />
        <circle cx="240" cy="36" r="42" fill="#8b5cf6" opacity="0.28" />
        <path d="M20 120 L70 54 L120 120 Z" fill="#4c1d95" opacity="0.85" />
        <path d="M110 120 L175 40 L240 120 Z" fill="#6d28d9" opacity="0.7" />
        <path d="M0 112 Q160 95 320 116 L320 140 L0 140 Z" fill="#0f172a" opacity="0.82" />
      </svg>
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />
      <span className="absolute top-2.5 left-2.5 text-xs font-semibold tracking-wide text-white/95 bg-slate-950/55 backdrop-blur-sm px-2 py-0.5 rounded-md">
        CEFR {cefrLevel}
      </span>
    </div>
  );
};
