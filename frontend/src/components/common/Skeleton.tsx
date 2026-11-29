import React from 'react';

export const Skeleton: React.FC<{ className?: string; rounded?: string }> = ({ className = '', rounded = 'rounded-2xl' }) => (
  <div className={`relative overflow-hidden bg-white/[0.055] ${rounded} ${className}`}>
    <div className="absolute inset-0 -translate-x-full animate-[premiumShimmer_1.8s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent" />
  </div>
);

export const MetricSkeleton: React.FC = () => (
  <div className="glass-card-lighter-zenta p-5 rounded-2xl">
    <Skeleton className="h-3 w-28" />
    <Skeleton className="mt-4 h-8 w-36" />
    <Skeleton className="mt-3 h-3 w-24" />
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#0B0F19]/80 p-4">
    <Skeleton className="mb-4 h-8 w-full" />
    <div className="space-y-3">{Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
  </div>
);

export const CardGridSkeleton: React.FC<{ cards?: number }> = ({ cards = 6 }) => (
  <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
    {Array.from({ length: cards }).map((_, i) => <div key={i} className="glass-card-lighter-zenta rounded-2xl p-5"><Skeleton className="h-4 w-32" /><Skeleton className="mt-4 h-8 w-48" /><Skeleton className="mt-5 h-28 w-full" /></div>)}
  </div>
);

export default Skeleton;
