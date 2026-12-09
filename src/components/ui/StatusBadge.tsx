import React from 'react';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'critical' | 'quantum';

interface StatusBadgeProps {
  label: string;
  tone?: StatusTone;
  size?: 'sm' | 'md';
  dot?: boolean;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  label,
  tone = 'neutral',
  size = 'sm',
  dot = true,
  className = ''
}) => {
  const toneMap: Record<StatusTone, { text: string; bg: string; border: string; dot: string; glow: string }> = {
    neutral: {
      text: 'text-slate-600 dark:text-slate-300',
      bg: 'bg-slate-100/90 dark:bg-slate-800/80',
      border: 'border-slate-300 dark:border-slate-700',
      dot: 'bg-slate-400',
      glow: ''
    },
    info: {
      text: 'text-sky-600 dark:text-sky-300',
      bg: 'bg-sky-50 dark:bg-sky-950/60',
      border: 'border-sky-300/80 dark:border-sky-700/60',
      dot: 'bg-sky-500 shadow-[0_0_8px_rgba(56,189,248,0.8)]',
      glow: 'shadow-xs'
    },
    success: {
      text: 'text-emerald-600 dark:text-emerald-300',
      bg: 'bg-emerald-50 dark:bg-emerald-950/60',
      border: 'border-emerald-300/80 dark:border-emerald-700/60',
      dot: 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]',
      glow: 'shadow-xs'
    },
    warning: {
      text: 'text-amber-600 dark:text-amber-300',
      bg: 'bg-amber-50 dark:bg-amber-950/60',
      border: 'border-amber-300/80 dark:border-amber-700/60',
      dot: 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]',
      glow: 'shadow-xs'
    },
    critical: {
      text: 'text-rose-600 dark:text-rose-300',
      bg: 'bg-rose-50 dark:bg-rose-950/60',
      border: 'border-rose-300/80 dark:border-rose-700/60',
      dot: 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)] animate-pulse',
      glow: 'shadow-xs'
    },
    quantum: {
      text: 'text-indigo-600 dark:text-indigo-300',
      bg: 'bg-indigo-50 dark:bg-indigo-950/60',
      border: 'border-indigo-300/80 dark:border-indigo-700/60',
      dot: 'bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.8)]',
      glow: 'shadow-xs'
    }
  };

  const current = toneMap[tone];
  const sizeClasses = size === 'sm' ? 'text-[10px] px-2 py-0.5' : 'text-[11px] px-2.5 py-0.5';

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono font-semibold rounded-md border ${current.bg} ${current.border} ${current.text} ${current.glow} ${sizeClasses} transition-all duration-150 select-none ${className}`}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${current.dot}`}
          aria-hidden="true"
        />
      )}
      <span className="truncate tracking-wide">{label}</span>
    </span>
  );
};
