import { useState } from 'react';
import type { CurrencyCode } from '../types/domain';
import { formatMoney } from '../engine/money';

export interface ChartSeriesPoint {
  label: string;
  calculated: number;
  declared: number;
  paid: number;
}

export interface AuthoritySlice {
  id: string;
  label: string;
  amount: number;
  color: string;
}

export interface DualLinePoint {
  label: string;
  fiscal: number;
  social: number;
}

function formatCompactAxis(value: number, currency: CurrencyCode): string {
  if (value === 0) return '0';
  const suffix = currency === 'USD' ? '$' : '';
  if (value >= 1_000_000) {
    const m = value / 1_000_000;
    return `${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1).replace('.', ',')}M${suffix}`;
  }
  if (value >= 1_000) {
    const k = value / 1_000;
    return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1).replace('.', ',')}k${suffix}`;
  }
  return `${Math.round(value)}${suffix}`;
}

function formatCompactCenter(value: number): { main: string; unit: string } {
  if (value >= 1_000_000) {
    return { main: (value / 1_000_000).toFixed(2).replace('.', ','), unit: 'M' };
  }
  if (value >= 10_000) {
    return { main: (value / 1_000).toFixed(1).replace('.', ','), unit: 'k' };
  }
  return {
    main: value.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
    unit: '',
  };
}

export function AuthorityDonutChart({
  slices,
  currency,
  onEmptyAction,
}: {
  slices: AuthoritySlice[];
  currency: CurrencyCode;
  onEmptyAction?: () => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const total = slices.reduce((acc, s) => acc + s.amount, 0);
  const activeSlice = slices.find((s) => s.id === hoveredId) ?? null;

  const size = 180;
  const center = size / 2;
  const radius = 64;
  const strokeWidth = 26;
  const circumference = 2 * Math.PI * radius;

  const centerInfo = formatCompactCenter(activeSlice ? activeSlice.amount : total);

  let offsetAcc = 0;
  const segments =
    total > 0
      ? slices
          .filter((s) => s.amount > 0)
          .map((s) => {
            const pct = s.amount / total;
            const dash = pct * circumference;
            const gap = circumference - dash;
            const dashOffset = -offsetAcc;
            offsetAcc += dash;
            return { ...s, pct, dash, gap, dashOffset };
          })
      : [];

  if (total <= 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center space-y-2.5">
        <svg viewBox={`0 0 ${size} ${size}`} className="w-36 h-36" aria-hidden="true">
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth={strokeWidth}
          />
          <text
            x={center}
            y={center + 4}
            textAnchor="middle"
            className="fill-slate-400 text-xs font-mono"
          >
            0,00 {currency === 'USD' ? '$' : 'FC'}
          </text>
        </svg>
        <p className="text-xs text-slate-500 max-w-[230px]">
          Aucune charge calculée ou déclarée en {currency === 'USD' ? 'USD' : 'FC'} sur cette période.
        </p>
        {onEmptyAction && (
          <button
            type="button"
            onClick={onEmptyAction}
            className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
          >
            Calculer une obligation
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4 w-full">
      <div className="relative w-40 h-40 shrink-0">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="w-full h-full -rotate-90"
          role="img"
          aria-label="Répartition des charges par administration"
        >
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="#F1F5F9"
            strokeWidth={strokeWidth}
          />
          {segments.map((seg) => {
            const isDimmed = hoveredId !== null && hoveredId !== seg.id;
            return (
              <circle
                key={seg.id}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={hoveredId === seg.id ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={`${seg.dash} ${seg.gap}`}
                strokeDashoffset={seg.dashOffset}
                className="transition-all duration-150 cursor-pointer"
                opacity={isDimmed ? 0.35 : 1}
                onMouseEnter={() => setHoveredId(seg.id)}
                onMouseLeave={() => setHoveredId(null)}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-3">
          <span className="text-base font-bold font-mono tabular-nums text-slate-900 leading-tight">
            {centerInfo.main}
            {centerInfo.unit ? ` ${centerInfo.unit}` : ''}
          </span>
          <span className="text-[11px] font-medium text-slate-500 mt-0.5 truncate max-w-[100px]">
            {activeSlice ? activeSlice.label : `${currency === 'USD' ? 'USD' : 'FC'} Total`}
          </span>
        </div>
      </div>

      <div className="w-full space-y-1.5">
        {slices.map((s) => {
          const pct = total > 0 ? (s.amount / total) * 100 : 0;
          const active = hoveredId === s.id;
          return (
            <div
              key={s.id}
              onMouseEnter={() => setHoveredId(s.id)}
              onMouseLeave={() => setHoveredId(null)}
              className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 transition-colors cursor-pointer ${
                active ? 'bg-slate-50' : ''
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span className="text-xs font-semibold text-slate-800 whitespace-nowrap">
                  {s.label}
                </span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                <span className="text-[11px] text-slate-500 whitespace-nowrap">
                  {formatMoney(s.amount, currency)}
                </span>
                <span className="text-xs font-semibold text-slate-900 w-12 text-right whitespace-nowrap">
                  {pct.toFixed(1).replace('.', ',')} %
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function FiscalEvolutionChart({
  title,
  subtitle,
  data,
  currency,
}: {
  title: string;
  subtitle: string;
  data: ChartSeriesPoint[];
  currency: CurrencyCode;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxRaw = Math.max(
    1,
    ...data.flatMap((d) => [d.calculated, d.declared, d.paid]),
  );
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxRaw)));
  const maxVal = Math.max(10, Math.ceil(maxRaw / magnitude) * magnitude);

  const width = 620;
  const height = 250;
  const padLeft = 46;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const groupW = data.length > 0 ? plotW / data.length : plotW;

  const activePoint = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="flex flex-col h-full justify-between">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-1.5 bg-[#0B192C] inline-block rounded-full" />
            Calculé
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-1.5 bg-[#1D4ED8] inline-block rounded-full" />
            Déclaré
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-1.5 bg-[#16A34A] inline-block rounded-full" />
            Payé
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-[220px] flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-md">
          Aucune donnée enregistrée pour cette devise.
        </div>
      ) : (
        <div className="relative flex-1 flex flex-col justify-between pt-1">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-visible my-auto"
            role="img"
            aria-label={title}
          >
            {[0, 0.33, 0.66, 1].map((ratio) => {
              const y = padTop + plotH * (1 - ratio);
              const val = maxVal * ratio;
              return (
                <g key={ratio}>
                  <line
                    x1={padLeft}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono tabular-nums"
                  >
                    {formatCompactAxis(val, currency)}
                  </text>
                </g>
              );
            })}

            {data.map((pt, idx) => {
              const xCenter = padLeft + idx * groupW + groupW / 2;
              const barW = Math.min(14, Math.max(6, groupW / 4.2));
              const hCalc = (pt.calculated / maxVal) * plotH;
              const hDecl = (pt.declared / maxVal) * plotH;
              const hPaid = (pt.paid / maxVal) * plotH;
              const isHovered = hoveredIdx === idx;

              return (
                <g
                  key={pt.label}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-pointer"
                >
                  {isHovered && (
                    <rect
                      x={padLeft + idx * groupW + 2}
                      y={padTop}
                      width={Math.max(10, groupW - 4)}
                      height={plotH}
                      rx="6"
                      fill="#F1F5F9"
                    />
                  )}
                  <rect
                    x={xCenter - barW * 1.65}
                    y={padTop + plotH - Math.max(2, hCalc)}
                    width={barW}
                    height={Math.max(2, hCalc)}
                    rx="3"
                    fill="#0B192C"
                    opacity={hoveredIdx === null || isHovered ? 0.9 : 0.4}
                  />
                  <rect
                    x={xCenter - barW * 0.5}
                    y={padTop + plotH - Math.max(2, hDecl)}
                    width={barW}
                    height={Math.max(2, hDecl)}
                    rx="3"
                    fill="#1D4ED8"
                    opacity={hoveredIdx === null || isHovered ? 1 : 0.4}
                  />
                  <rect
                    x={xCenter + barW * 0.65}
                    y={padTop + plotH - Math.max(2, hPaid)}
                    width={barW}
                    height={Math.max(2, hPaid)}
                    rx="3"
                    fill="#16A34A"
                    opacity={hoveredIdx === null || isHovered ? 1 : 0.4}
                  />
                  <text
                    x={xCenter}
                    y={height - 8}
                    textAnchor="middle"
                    className={`text-[10px] font-mono ${
                      isHovered ? 'fill-slate-900 font-semibold' : 'fill-slate-500'
                    }`}
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>

          <div className="mt-2 pt-2 border-t border-slate-100 min-h-[28px] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-600">
            {activePoint ? (
              <>
                <span className="font-semibold text-slate-900">{activePoint.label}</span>
                <span>Calculé : {formatMoney(activePoint.calculated, currency)}</span>
                <span className="text-[#1D4ED8]">Déclaré : {formatMoney(activePoint.declared, currency)}</span>
                <span className="text-[#15803D] font-semibold">Payé : {formatMoney(activePoint.paid, currency)}</span>
              </>
            ) : (
              <span className="text-[11px] font-sans text-slate-400">
                Survolez une période pour inspecter les montants exacts en {currency === 'USD' ? 'Dollars' : 'Francs Congolais'}.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ObligationStatusRingChart({
  paidCount,
  pendingPaymentCount,
  overdueCount,
  toCalculateCount,
}: {
  paidCount: number;
  pendingPaymentCount: number;
  overdueCount: number;
  toCalculateCount: number;
}) {
  const total = paidCount + pendingPaymentCount + overdueCount + toCalculateCount;
  const pctPaid = total > 0 ? Math.round((paidCount / total) * 100) : 0;

  const size = 136;
  const center = size / 2;
  const radius = 48;
  const strokeWidth = 17;
  const circumference = 2 * Math.PI * radius;

  const items = [
    { label: 'Payées', count: paidCount, color: '#16A34A' },
    { label: 'À payer', count: pendingPaymentCount, color: '#F59E0B' },
    { label: 'En retard', count: overdueCount, color: '#DC2626' },
    { label: 'À calculer', count: toCalculateCount, color: '#94A3B8' },
  ];

  let offsetAcc = 0;
  const segments =
    total > 0
      ? items
          .filter((i) => i.count > 0)
          .map((i) => {
            const dash = (i.count / total) * circumference;
            const gap = circumference - dash;
            const dashOffset = -offsetAcc;
            offsetAcc += dash;
            return { ...i, dash, gap, dashOffset };
          })
      : [];

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative w-32 h-32 shrink-0">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="w-full h-full -rotate-90"
          role="img"
          aria-label="Statut des obligations"
        >
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="#F1F5F9"
            strokeWidth={strokeWidth}
          />
          {segments.map((seg) => (
            <circle
              key={seg.label}
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeWidth}
              strokeDasharray={`${seg.dash} ${seg.gap}`}
              strokeDashoffset={seg.dashOffset}
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {pctPaid}%
          </span>
          <span className="text-[10px] text-slate-500">Soldées</span>
        </div>
      </div>

      <div className="w-full grid grid-cols-2 gap-x-4 gap-y-2">
        {items.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-700 whitespace-nowrap">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: item.color }}
              />
              <span>{item.label}</span>
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {item.count}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FiscalVsSocialLineChart({
  data,
  currency,
}: {
  data: DualLinePoint[];
  currency: CurrencyCode;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxRaw = Math.max(1, ...data.flatMap((d) => [d.fiscal, d.social]));
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxRaw)));
  const maxVal = Math.max(10, Math.ceil(maxRaw / magnitude) * magnitude);

  const width = 520;
  const height = 185;
  const padLeft = 46;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getCoords = (idx: number, val: number) => {
    const x =
      data.length <= 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (data.length - 1)) * plotW;
    const y = padTop + plotH - (val / maxVal) * plotH;
    return { x, y };
  };

  const buildPath = (vals: number[]) =>
    vals
      .map((v, idx) => {
        const { x, y } = getCoords(idx, v);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

  const buildArea = (vals: number[]) => {
    if (vals.length === 0) return '';
    const line = buildPath(vals);
    const last = getCoords(vals.length - 1, 0);
    const first = getCoords(0, 0);
    return `${line} L ${last.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${first.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;
  };

  const fiscalVals = data.map((d) => d.fiscal);
  const socialVals = data.map((d) => d.social);
  const activeIdx = hoveredIdx !== null ? hoveredIdx : data.length > 0 ? data.length - 1 : null;
  const activePoint = activeIdx !== null ? data[activeIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Charges fiscales et sociales</h3>
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1.5 bg-[#1D4ED8] rounded-full inline-block" />
            Charges fiscales
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1.5 bg-[#16A34A] rounded-full inline-block" />
            Charges sociales
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-[160px] flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-md">
          Aucune série mensuelle disponible.
        </div>
      ) : (
        <div>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-visible"
            role="img"
            aria-label="Charges fiscales et sociales"
          >
            <defs>
              <linearGradient id="fiscalAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1D4ED8" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="socialAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#16A34A" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#16A34A" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {[0, 0.33, 0.66, 1].map((ratio) => {
              const y = padTop + plotH * (1 - ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padLeft}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono tabular-nums"
                  >
                    {formatCompactAxis(maxVal * ratio, currency)}
                  </text>
                </g>
              );
            })}

            {data.length > 1 && (
              <>
                <path d={buildArea(fiscalVals)} fill="url(#fiscalAreaGrad)" />
                <path d={buildArea(socialVals)} fill="url(#socialAreaGrad)" />
                <path
                  d={buildPath(fiscalVals)}
                  fill="none"
                  stroke="#1D4ED8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={buildPath(socialVals)}
                  fill="none"
                  stroke="#16A34A"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            )}

            {data.map((pt, idx) => {
              const pf = getCoords(idx, pt.fiscal);
              const ps = getCoords(idx, pt.social);
              const isActive = activeIdx === idx;
              return (
                <g
                  key={pt.label}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={pf.x - 16}
                    y={padTop}
                    width="32"
                    height={plotH}
                    fill="transparent"
                  />
                  {isActive && (
                    <line
                      x1={pf.x}
                      x2={pf.x}
                      y1={padTop}
                      y2={padTop + plotH}
                      stroke="#CBD5E1"
                      strokeDasharray="2 2"
                    />
                  )}
                  <circle
                    cx={pf.x}
                    cy={pf.y}
                    r={isActive ? 5 : 3.5}
                    fill="#1D4ED8"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                  <circle
                    cx={ps.x}
                    cy={ps.y}
                    r={isActive ? 5 : 3.5}
                    fill="#16A34A"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                  <text
                    x={pf.x}
                    y={height - 8}
                    textAnchor="middle"
                    className={`text-[10px] font-mono ${
                      isActive ? 'fill-slate-900 font-semibold' : 'fill-slate-400'
                    }`}
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {activePoint && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 bg-[#0B192C] text-white rounded-md px-3 py-1.5 text-xs font-mono tabular-nums">
              <span className="font-semibold text-slate-200">{activePoint.label}</span>
              <span>Fiscal : {formatMoney(activePoint.fiscal, currency)}</span>
              <span className="text-emerald-300">Social : {formatMoney(activePoint.social, currency)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
