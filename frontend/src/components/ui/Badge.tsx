import React from 'react';

type Variant = 'neutral' | 'orange' | 'green' | 'red' | 'amber' | 'blue';

const STYLES: Record<Variant, string> = {
  neutral:
    'bg-neutral-100 text-neutral-700 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700',
  orange:
    'bg-brand-50 text-brand-700 border-brand-200 dark:bg-brand-950/60 dark:text-brand-300 dark:border-brand-800',
  green:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  red: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  amber:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  blue: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
};

export function Badge({
  children,
  variant = 'neutral',
  className = ''
}: {
  children: React.ReactNode;
  variant?: Variant;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium capitalize ${STYLES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}

export function statusToVariant(status: string): Variant {
  switch (status) {
    case 'published':
    case 'active':
    case 'completed':
      return 'green';
    case 'in_progress':
      return 'orange';
    case 'locked':
    case 'terminated':
    case 'critical':
      return 'red';
    case 'scheduled':
    case 'warned':
    case 'warning':
      return 'amber';
    case 'cancelled':
    case 'expired':
    case 'archived':
    case 'draft':
    default:
      return 'neutral';
  }
}
