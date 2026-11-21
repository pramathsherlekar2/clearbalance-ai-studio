import React from 'react';
import { X } from 'lucide-react';

export function Card({
  children,
  className = '',
  padding = 'p-5',
}: {
  children: React.ReactNode;
  className?: string;
  padding?: string;
}) {
  return (
    <div
      className={`bg-[#FAF6EC] border border-[#E1D7C5] rounded-2xl shadow-[0_2px_12px_rgba(90,62,43,0.05)] ${padding} ${className}`}
    >
      {children}
    </div>
  );
}

interface SummaryStatCardProps {
  title: string;
  value: string;
  subtitle: string;
  subtitleTone?: 'positive' | 'warning' | 'neutral';
  iconBg: string;
  icon: React.ReactNode;
  accent?: 'sage' | 'amber' | 'terracotta';
}

export function SummaryStatCard({
  title,
  value,
  subtitle,
  subtitleTone = 'neutral',
  iconBg,
  icon,
  accent,
}: SummaryStatCardProps) {
  const toneClass =
    subtitleTone === 'positive'
      ? 'text-[#5A7B41]'
      : subtitleTone === 'warning'
        ? 'text-[#B4532A]'
        : 'text-[#6B5342]';

  const resolvedAccent =
    accent ??
    (iconBg.toUpperCase().includes('D5851F')
      ? 'amber'
      : iconBg.toUpperCase().includes('B45') || iconBg.toUpperCase().includes('C66')
        ? 'terracotta'
        : 'sage');

  const waveFill =
    resolvedAccent === 'amber'
      ? '#F4D8AE'
      : resolvedAccent === 'terracotta'
        ? '#F1CEC2'
        : '#D7E5C8';

  const waveFillSecondary =
    resolvedAccent === 'amber'
      ? '#EBC186'
      : resolvedAccent === 'terracotta'
        ? '#E7B4A3'
        : '#BFD4A7';

  return (
    <Card
      padding="p-4 sm:p-5"
      className="relative overflow-hidden flex items-center gap-3.5 transition-shadow hover:shadow-[0_6px_18px_rgba(90,62,43,0.08)]"
    >
      {/* Botanical / Pastel Curved Bottom-Right Accent Wave matching Visual Reference */}
      <svg
        viewBox="0 0 180 70"
        preserveAspectRatio="none"
        className="pointer-events-none absolute right-0 bottom-0 w-36 h-14 opacity-70"
        aria-hidden="true"
      >
        <path
          d="M25,70 C75,65 110,25 180,10 L180,70 Z"
          fill={waveFill}
        />
        <path
          d="M75,70 C115,62 145,35 180,28 L180,70 Z"
          fill={waveFillSecondary}
          fillOpacity="0.65"
        />
      </svg>

      <div
        className="relative z-10 w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-[#FAF6EC] shadow-sm"
        style={{ backgroundColor: iconBg }}
      >
        {icon}
      </div>
      <div className="relative z-10 min-w-0 flex-1">
        <p className="text-xs font-medium text-[#6B5342] truncate">{title}</p>
        <p className="text-xl sm:text-2xl font-bold text-[#3B281B] tabular-nums tracking-tight mt-0.5 truncate">
          {value}
        </p>
        <p className={`text-xs font-medium mt-1 truncate ${toneClass}`}>{subtitle}</p>
      </div>
    </Card>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'walnut' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const variants = {
    primary: 'bg-[#87A96B] text-[#FAF6EC] hover:bg-[#6E8F53] shadow-sm',
    walnut: 'bg-[#5A3E2B] text-[#FAF6EC] hover:bg-[#432D1E] shadow-sm',
    secondary: 'bg-[#EDE5D6] text-[#3B281B] border border-[#D4C7B1] hover:bg-[#E4D9C5]',
    ghost: 'bg-transparent text-[#5A3E2B] hover:bg-[#E9E0CF]',
    danger: 'bg-[#B44634] text-[#FAF6EC] hover:bg-[#993828]',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs rounded-lg',
    md: 'px-4 py-2 text-sm rounded-xl',
    lg: 'px-5 py-2.5 text-sm rounded-xl',
  };

  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5A3E2B] ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4">
      <div className="w-12 h-12 rounded-2xl bg-[#E8DFCE] text-[#5A3E2B] flex items-center justify-center mb-3">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-[#3B281B] mb-1">{title}</h3>
      <p className="text-sm text-[#6B5342] max-w-md mb-4 leading-relaxed">{description}</p>
      {action}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2D1E14]/50 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg bg-[#F7F3EA] border border-[#D8CCB7] rounded-2xl shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E3D9C7] bg-[#EFE8DA]">
          <h3 className="text-base font-semibold text-[#3B281B]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-[#6B5342] hover:bg-[#E4D9C5] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 rounded-xl bg-[#E7DEC9]" />
      ))}
    </div>
  );
}
