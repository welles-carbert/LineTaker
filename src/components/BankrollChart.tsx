import { useState } from 'react';
import { STARTING_BANKROLL, type BankrollPoint } from '../utils/bettingMath';
import { formatCurrency } from '../utils/storage';

interface BankrollChartProps {
  points: BankrollPoint[];
}

export function BankrollChart({ points }: BankrollChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 760;
  const height = 240;
  const padLeft = 64;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 34;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = points.map((p) => p.bankroll);
  const rawMin = Math.min(STARTING_BANKROLL, ...values);
  const rawMax = Math.max(STARTING_BANKROLL, ...values);
  const spread = Math.max(40, rawMax - rawMin);
  const minVal = Math.floor((rawMin - spread * 0.18) / 10) * 10;
  const maxVal = Math.ceil((rawMax + spread * 0.18) / 10) * 10;
  const valRange = Math.max(1, maxVal - minVal);

  const getX = (idx: number) => {
    if (points.length <= 1) return padLeft;
    return padLeft + (idx / (points.length - 1)) * plotW;
  };

  const getY = (val: number) => {
    return padTop + ((maxVal - val) / valRange) * plotH;
  };

  const baselineY = getY(STARTING_BANKROLL);
  const latestVal = points[points.length - 1]?.bankroll ?? STARTING_BANKROLL;
  const isUp = latestVal >= STARTING_BANKROLL;
  const strokeColor = isUp ? '#22C55E' : '#EF4444';

  const polylinePoints =
    points.length > 1
      ? points.map((p, idx) => `${getX(idx).toFixed(1)},${getY(p.bankroll).toFixed(1)}`).join(' ')
      : `${padLeft},${baselineY.toFixed(1)} ${width - padRight},${baselineY.toFixed(1)}`;

  const areaPath =
    points.length > 1
      ? `M ${getX(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
        points.map((p, idx) => `L ${getX(idx).toFixed(1)} ${getY(p.bankroll).toFixed(1)}`).join(' ') +
        ` L ${getX(points.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [maxVal, (maxVal + minVal) / 2, minVal];
  const activePoint =
    hoveredIdx !== null && points[hoveredIdx]
      ? points[hoveredIdx]
      : points[points.length - 1];

  return (
    <div className="rounded-xl border border-[#232E45] bg-[#151C2B] p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4">
        <div>
          <h3 className="font-display text-lg font-bold tracking-wide text-[#F3F6FC]">
            Paper Bankroll Curve
          </h3>
          <p className="text-xs text-[#8C9BB5]">
            {points.length > 1
              ? `${points.length - 1} settled paper bet${points.length - 1 === 1 ? '' : 's'} · $1,000 baseline`
              : 'Starts at $1,000.00 · Curve updates as finished games are graded'}
          </p>
        </div>

        {activePoint && (
          <div className="text-right font-mono-num text-xs">
            <span className="text-[#9BA8C0]">{activePoint.betLabel}</span>
            <span className="mx-2 text-[#475569]">·</span>
            <span className="font-semibold text-[#F3F6FC]">
              {formatCurrency(activePoint.bankroll)}
            </span>
            {activePoint.index > 0 && (
              <span
                className={`ml-2 font-semibold ${
                  activePoint.delta > 0
                    ? 'text-[#22C55E]'
                    : activePoint.delta < 0
                    ? 'text-[#EF4444]'
                    : 'text-[#9BA8C0]'
                }`}
              >
                ({formatCurrency(activePoint.delta, true)})
              </span>
            )}
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Paper bankroll over time chart. Current bankroll ${formatCurrency(latestVal)}.`}
          className="h-56 w-full min-w-[460px]"
        >
          <defs>
            <linearGradient id="bankrollFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal gridlines + Y labels */}
          {yTicks.map((tick, i) => {
            const y = getY(tick);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#232E45"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill="#8C9BB5"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  ${Math.round(tick)}
                </text>
              </g>
            );
          })}

          {/* $1,000 Starting Bankroll reference dashed line */}
          <line
            x1={padLeft}
            y1={baselineY}
            x2={width - padRight}
            y2={baselineY}
            stroke="#FF8A3D"
            strokeOpacity="0.45"
            strokeDasharray="4 4"
            strokeWidth="1.2"
          />

          {/* Area fill */}
          {areaPath && <path d={areaPath} fill="url(#bankrollFill)" />}

          {/* Bankroll line */}
          <polyline
            fill="none"
            stroke={points.length > 1 ? strokeColor : '#64748B'}
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylinePoints}
          />

          {/* Interactive Data Points */}
          {points.map((pt, idx) => {
            const cx = getX(idx);
            const cy = getY(pt.bankroll);
            const isHovered = hoveredIdx === idx;
            const showXLabel =
              points.length <= 8 ||
              idx === 0 ||
              idx === points.length - 1 ||
              idx % Math.ceil(points.length / 6) === 0;

            return (
              <g key={pt.index}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5.5 : 3.5}
                  fill={idx === 0 ? '#FF8A3D' : strokeColor}
                  stroke="#151C2B"
                  strokeWidth="1.8"
                  className="cursor-pointer transition-all"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
                {showXLabel && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    fill="#7B8BA6"
                    fontSize="10.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pt.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
