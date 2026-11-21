import { useState } from 'react';
import {
  CategoryBreakdownItem,
  ForecastPoint,
  MonthlyTrendPoint,
  formatCompactCurrency,
  formatCurrency,
} from '../../lib/formatters';
import { CurrencyCode, TransactionCategory } from '../../types/finance';

export function CircularHealthGauge({ score }: { score: number }) {
  const clamped = Math.min(100, Math.max(0, Math.round(score)));
  const size = 180;
  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 0.78;
  const arcLength = circumference * arcFraction;
  const filledLength = arcLength * (clamped / 100);

  return (
    <div className="relative inline-flex items-center justify-center w-[176px] h-[176px] shrink-0">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-[225deg]">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E4DAC8"
          strokeWidth={strokeWidth}
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeLinecap="round"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#6E8F53"
          strokeWidth={strokeWidth}
          strokeDasharray={`${filledLength} ${circumference}`}
          strokeLinecap="round"
          className="transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-4xl font-bold tracking-tight text-[#3B281B] tabular-nums leading-none">
          {clamped}
        </span>
        <span className="text-sm font-medium text-[#7D6857] tabular-nums mt-1">/100</span>
      </div>
    </div>
  );
}

interface SpendingDonutChartProps {
  items: CategoryBreakdownItem[];
  totalSpent: number;
  currency: CurrencyCode;
  onSelectCategory?: (category: TransactionCategory) => void;
}

export function SpendingDonutChart({
  items,
  totalSpent,
  currency,
  onSelectCategory,
}: SpendingDonutChartProps) {
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);
  const nonZero = items.filter((i) => i.amount > 0);

  const size = 188;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 68;
  const strokeWidth = 34;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-[188px] h-[188px] shrink-0 flex items-center justify-center">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          {nonZero.length === 0 ? (
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke="#DDD3C0"
              strokeWidth={strokeWidth}
            />
          ) : (
            nonZero.map((item) => {
              const fraction = item.amount / Math.max(1, totalSpent);
              const gap = nonZero.length > 1 ? 3 : 0;
              const segLen = Math.max(2, fraction * circumference - gap);
              const dashOffset = -cumulativeOffset;
              cumulativeOffset += fraction * circumference;
              const isHovered = hoveredCat === item.category;

              return (
                <circle
                  key={item.category}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${segLen} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  className="cursor-pointer transition-all duration-200"
                  onMouseEnter={() => setHoveredCat(item.category)}
                  onMouseLeave={() => setHoveredCat(null)}
                  onClick={() => onSelectCategory?.(item.category)}
                />
              );
            })
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
          <span className="text-lg font-bold text-[#3B281B] tabular-nums leading-tight">
            {formatCurrency(totalSpent, currency)}
          </span>
          <span className="text-xs text-[#7D6857] mt-0.5">Total Spent</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {items.map((item) => {
          const isHovered = hoveredCat === item.category;
          return (
            <button
              key={item.category}
              type="button"
              onMouseEnter={() => setHoveredCat(item.category)}
              onMouseLeave={() => setHoveredCat(null)}
              onClick={() => onSelectCategory?.(item.category)}
              className={`w-full flex items-center justify-between text-left px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                isHovered ? 'bg-[#EAE0CE]' : 'hover:bg-[#EFE6D6]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span className="text-sm font-medium text-[#4A3424] truncate">{item.category}</span>
              </span>
              <span className="flex items-center gap-3 shrink-0 tabular-nums">
                <span className="text-xs text-[#7D6857] w-8 text-right">{item.percentage}%</span>
                <span className="text-sm font-semibold text-[#3B281B] w-20 text-right">
                  {formatCurrency(item.amount, currency)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface CashFlowLineChartProps {
  points: ForecastPoint[];
  currency: CurrencyCode;
}

export function CashFlowLineChart({ points, currency }: CashFlowLineChartProps) {
  const [activeIdx, setActiveIdx] = useState<number>(Math.max(0, points.length - 1));

  const width = 560;
  const height = 165;
  const padL = 50;
  const padR = 20;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allValues = points.flatMap((p) => [p.projectedBalance, p.expectedExpenses]);
  const rawMax = Math.max(1000, ...allValues);
  const maxVal = Math.ceil(rawMax / 1000) * 1000;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(maxVal * r));

  const getX = (idx: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const getY = (val: number) => padT + plotH - (Math.max(0, val) / maxVal) * plotH;

  const balancePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.projectedBalance).toFixed(1)}`)
    .join(' ');
  const expensePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.expectedExpenses).toFixed(1)}`)
    .join(' ');
  const areaPath =
    points.length > 0
      ? `${balancePath} L ${getX(points.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${getX(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const activePoint = points[activeIdx] ?? points[0];

  return (
    <div className="w-full relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        <defs>
          <linearGradient id="cbBalanceArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#87A96B" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#87A96B" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {ticks.map((tickVal) => {
          const y = getY(tickVal);
          return (
            <g key={tickVal}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#E4DAC8" strokeWidth="1" />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[#7D6857] text-[10px] font-mono"
              >
                {formatCompactCurrency(tickVal, currency)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#cbBalanceArea)" />}

        {balancePath && (
          <path d={balancePath} fill="none" stroke="#6E8F53" strokeWidth="2.5" strokeLinecap="round" />
        )}

        {expensePath && (
          <path
            d={expensePath}
            fill="none"
            stroke="#D5851F"
            strokeWidth="2"
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
        )}

        {points.map((p, i) => {
          const x = getX(i);
          const yBal = getY(p.projectedBalance);
          const isSelected = i === activeIdx;
          return (
            <g key={p.isoDate} className="cursor-pointer" onMouseEnter={() => setActiveIdx(i)}>
              <line
                x1={x}
                x2={x}
                y1={padT}
                y2={padT + plotH}
                stroke={isSelected ? '#87A96B' : 'transparent'}
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <circle
                cx={x}
                cy={yBal}
                r={isSelected ? 5.5 : 3.5}
                fill="#6E8F53"
                stroke="#FAF6EC"
                strokeWidth="2"
              />
              <circle
                cx={x}
                cy={getY(p.expectedExpenses)}
                r={3}
                fill="#D5851F"
              />
              <text
                x={x}
                y={height - 6}
                textAnchor="middle"
                className="fill-[#6B5342] text-[11px] font-medium"
              >
                {p.dateLabel}
              </text>
              <rect x={x - 32} y={padT} width={64} height={plotH} fill="transparent" />
            </g>
          );
        })}
      </svg>

      {activePoint && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#6E8F53] text-[#FAF6EC] text-xs shadow-sm">
          <span className="font-semibold">
            {activePoint.dateLabel} Forecast
          </span>
          <div className="flex items-center gap-4 tabular-nums">
            <span>
              Projected Balance:{' '}
              <strong className="text-[#FAF6EC]">
                {formatCurrency(activePoint.projectedBalance, currency)}
              </strong>
            </span>
            <span>
              Expected Outflow:{' '}
              <strong className="text-[#FDE4B9]">
                {formatCurrency(activePoint.expectedExpenses, currency)}
              </strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

interface MonthlyTrendBarChartProps {
  points: MonthlyTrendPoint[];
  currency: CurrencyCode;
}

export function MonthlyTrendBarChart({ points, currency }: MonthlyTrendBarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number>(Math.max(0, points.length - 1));

  const width = 440;
  const height = 160;
  const padL = 46;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(1000, ...points.flatMap((p) => [p.income, p.expenses]));
  const roundedMax = Math.ceil(maxVal / 1000) * 1000;
  const ticks = [0, 0.33, 0.66, 1].map((r) => Math.round(roundedMax * r));

  const groupWidth = points.length > 0 ? plotW / points.length : plotW;
  const barW = Math.min(18, Math.max(10, groupWidth * 0.28));
  const activePoint = points[hoveredIdx] ?? points[points.length - 1];

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-40 overflow-visible">
        {ticks.map((t) => {
          const y = padT + plotH - (t / roundedMax) * plotH;
          return (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#E4DAC8" strokeWidth="1" />
              <text
                x={padL - 7}
                y={y + 3.5}
                textAnchor="end"
                className="fill-[#7D6857] text-[10px] font-mono"
              >
                {formatCompactCurrency(t, currency)}
              </text>
            </g>
          );
        })}

        {points.map((pt, idx) => {
          const cx = padL + groupWidth * idx + groupWidth / 2;
          const incH = Math.max(2, (pt.income / roundedMax) * plotH);
          const expH = Math.max(2, (pt.expenses / roundedMax) * plotH);
          const isHovered = idx === hoveredIdx;

          return (
            <g
              key={pt.monthKey}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
            >
              <rect
                x={cx - barW - 2}
                y={padT + plotH - incH}
                width={barW}
                height={incH}
                rx="3"
                fill={isHovered ? '#6E8F53' : '#87A96B'}
              />
              <rect
                x={cx + 2}
                y={padT + plotH - expH}
                width={barW}
                height={expH}
                rx="3"
                fill={isHovered ? '#B96F14' : '#D5851F'}
              />
              <text
                x={cx}
                y={height - 6}
                textAnchor="middle"
                className={`text-[10.5px] font-medium ${isHovered ? 'fill-[#3B281B] font-bold' : 'fill-[#6B5342]'}`}
              >
                {pt.monthLabel}
              </text>
            </g>
          );
        })}
      </svg>

      {activePoint && (
        <div className="mt-1.5 flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-[#F3EDE0] border border-[#E2D8C6] tabular-nums">
          <span className="font-semibold text-[#3B281B]">{activePoint.monthLabel}</span>
          <div className="flex items-center gap-3">
            <span className="text-[#5A7B41] font-semibold">
              In: {formatCurrency(activePoint.income, currency)}
            </span>
            <span className="text-[#B4532A] font-semibold">
              Out: {formatCurrency(activePoint.expenses, currency)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Stacked golden coins & rising botanical leaves matching the Smart Insight reference card */
export function SmartInsightBotanicalArt({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 150 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Rolling sage hills */}
      <path d="M0 130 C35 90, 95 95, 150 112 L150 130 Z" fill="#C4D5AE" fillOpacity="0.55" />
      <path d="M35 130 C75 96, 115 80, 150 92 L150 130 Z" fill="#9BB67D" fillOpacity="0.65" />
      {/* Sprouting botanical stem */}
      <path d="M126 112 C126 84, 128 60, 134 36" stroke="#6E8F53" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M127 80 C112 75, 102 64, 105 52 C118 54, 127 65, 127 80Z" fill="#87A96B" />
      <path d="M129 64 C140 57, 147 45, 144 35 C134 37, 128 50, 129 64Z" fill="#6E8F53" />
      <path d="M132 45 C124 34, 126 20, 136 14 C144 24, 141 38, 132 45Z" fill="#9BB67D" />
      {/* Gold coin stack */}
      <ellipse cx="82" cy="112" rx="18" ry="6" fill="#B9731C" />
      <ellipse cx="82" cy="108" rx="18" ry="6" fill="#E39D38" />
      <ellipse cx="82" cy="102" rx="18" ry="6" fill="#B9731C" />
      <ellipse cx="82" cy="98" rx="18" ry="6" fill="#EBB04E" />
      <ellipse cx="82" cy="92" rx="18" ry="6" fill="#B9731C" />
      <ellipse cx="82" cy="88" rx="18" ry="6" fill="#F2BE63" />
      {/* Taller front coin stack */}
      <ellipse cx="103" cy="115" rx="16" ry="5.5" fill="#B9731C" />
      <ellipse cx="103" cy="110" rx="16" ry="5.5" fill="#E39D38" />
      <ellipse cx="103" cy="104" rx="16" ry="5.5" fill="#B9731C" />
      <ellipse cx="103" cy="99" rx="16" ry="5.5" fill="#EBB04E" />
      <ellipse cx="103" cy="93" rx="16" ry="5.5" fill="#B9731C" />
      <ellipse cx="103" cy="88" rx="16" ry="5.5" fill="#E39D38" />
      <ellipse cx="103" cy="82" rx="16" ry="5.5" fill="#B9731C" />
      <ellipse cx="103" cy="77" rx="16" ry="5.5" fill="#F4C773" />
      <circle cx="96" cy="40" r="2.2" fill="#D5851F" fillOpacity="0.6" />
      <circle cx="78" cy="64" r="1.8" fill="#87A96B" fillOpacity="0.7" />
    </svg>
  );
}

/** Delicate top-right corner olive leaves matching Health Score & Twin cards in Visual Reference */
export function BotanicalCornerLeaves({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 90 90"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M88 4 C72 22, 66 38, 62 62" stroke="#96AE77" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M72 24 C56 22, 46 31, 49 41 C61 41, 70 33, 72 24Z" fill="#AFC492" fillOpacity="0.7" />
      <path d="M67 42 C53 45, 47 54, 52 62 C62 59, 67 51, 67 42Z" fill="#8EAD6C" fillOpacity="0.75" />
      <path d="M76 16 C82 6, 89 4, 88 15 C84 22, 78 21, 76 16Z" fill="#7C9C59" fillOpacity="0.8" />
    </svg>
  );
}

/** Layered emerald/sage leaf stack icon for Your Financial Twin card */
export function FinancialTwinLeafStackIcon({ className = 'w-11 h-11' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <path d="M24 34 L42 25 L24 16 L6 25 Z" fill="#A4BF87" />
      <path d="M24 28 L42 19 L24 10 L6 19 Z" fill="#87A96B" />
      <path d="M24 22 L40 14 L24 6 L8 14 Z" fill="#6E8F53" />
    </svg>
  );
}

export function BotanicalTwinIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 110"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="64" cy="96" rx="34" ry="8" fill="#DED3BF" />
      <path d="M64 96C64 72 64 50 64 34" stroke="#6E8F53" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M64 62C46 60 32 48 34 32C49 32 62 43 64 62Z" fill="#87A96B" fillOpacity="0.88" />
      <path d="M64 52C82 48 94 34 91 18C76 20 65 34 64 52Z" fill="#6E8F53" />
      <path d="M64 35C56 26 55 14 64 7C73 14 72 26 64 35Z" fill="#D5851F" fillOpacity="0.85" />
      <circle cx="96" cy="48" r="3" fill="#D5851F" fillOpacity="0.7" />
      <circle cx="28" cy="60" r="2.5" fill="#87A96B" fillOpacity="0.7" />
    </svg>
  );
}
