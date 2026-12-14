import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Dumbbell,
  HelpCircle,
  Home,
  ShieldCheck,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type { AppState, CompletedSession, LoadType } from '../types';
import { computeWeeklyLoadMetrics } from '../utils/pacing';
import { formatRpe } from '../utils/rpeMath';

export interface ProgressViewProps {
  state: AppState;
  onAnswer24hFlare: (sessionId: string, status: 'ok' | 'flared') => void;
  onDeleteSession: (sessionId: string) => void;
}

interface DataPoint {
  label: string;
  value: number;
  highlight?: 'ok' | 'warn';
}

function safeLocaleNum(val: number | null | undefined): string {
  const safe = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return (safe ?? 0).toLocaleString();
}

function formatSetWeightLabel(weight: number | null, loadType: LoadType): string {
  const finiteWeight =
    typeof weight === 'number' && Number.isFinite(weight) ? weight : null;

  if (loadType === 'bw') {
    return 'BW';
  }
  if (loadType === 'bw_plus') {
    return finiteWeight && finiteWeight > 0 ? `BW +${finiteWeight} lb` : 'BW';
  }
  if (loadType === 'assisted') {
    return finiteWeight !== null ? `Assist ${finiteWeight} lb` : 'Assist';
  }
  return `${finiteWeight ?? 0} lb`;
}

const MiniLineChart: React.FC<{
  points: DataPoint[];
  stroke: string;
  unit: string;
  minY?: number;
  maxY?: number;
}> = ({ points, stroke, unit, minY, maxY }) => {
  if (points.length === 0) {
    return (
      <div className="h-36 flex items-center justify-center text-xs text-gray-500 bg-[#11141a] rounded-2xl border border-[#222836]">
        Log workouts to see your trend line here.
      </div>
    );
  }

  const width = 320;
  const height = 136;
  const padL = 34;
  const padR = 24;
  const padT = 14;
  const padB = 24;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const vals = points.map((p) => p.value);
  const rawMin = minY !== undefined ? minY : Math.min(...vals);
  const rawMax = maxY !== undefined ? maxY : Math.max(...vals);
  const span = Math.max(1, rawMax - rawMin);
  const yMin = minY !== undefined ? minY : Math.max(0, Math.floor(rawMin - span * 0.15));
  const yMax = maxY !== undefined ? maxY : Math.ceil(rawMax + span * 0.15);
  const yRange = Math.max(1, yMax - yMin);

  const coords = points.map((pt, i) => {
    const x =
      points.length === 1
        ? padL + innerW / 2
        : padL + (i / (points.length - 1)) * innerW;
    const y = padT + innerH - ((pt.value - yMin) / yRange) * innerH;
    return { x, y, pt };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const yMid = Math.round((yMin + yMax) / 2);
  const dotRadius = coords.length > 14 ? 2.6 : 4.2;
  const midIdx = Math.floor((coords.length - 1) / 2);
  const latestPt = points[points.length - 1];

  return (
    <div className="bg-[#11141a] rounded-2xl border border-[#222836] p-2.5 space-y-1">
      {/* Latest value tag positioned cleanly above the SVG to prevent dot/polyline collisions */}
      <div className="flex items-center justify-between px-1 text-[11px] tnum">
        <span className="text-gray-500">Latest ({latestPt.label})</span>
        <span className="font-bold text-white">
          {latestPt.value}
          {unit}
        </span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36">
        {/* Horizontal gridlines */}
        {[yMin, yMid, yMax].map((tick, idx) => {
          const y = padT + innerH - ((tick - yMin) / yRange) * innerH;
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#232938"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                className="fill-gray-500 text-[9px] tnum"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Trend polyline */}
        {coords.length > 1 && (
          <polyline
            fill="none"
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polyline}
          />
        )}

        {/* Dots & labels */}
        {coords.map(({ x, y, pt }, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === coords.length - 1;
          const showLabel =
            isFirst || isLast || coords.length <= 6 || (coords.length >= 7 && idx === midIdx);
          const anchor =
            coords.length === 1
              ? 'middle'
              : isLast
              ? 'end'
              : isFirst
              ? 'start'
              : 'middle';

          return (
            <g key={idx}>
              <circle
                cx={x}
                cy={y}
                r={dotRadius}
                fill={
                  pt.highlight === 'warn'
                    ? '#f59e0b'
                    : pt.highlight === 'ok'
                    ? '#10b981'
                    : stroke
                }
                stroke="#0f1115"
                strokeWidth="1.5"
              />
              {showLabel && (
                <text
                  x={x}
                  y={height - 6}
                  textAnchor={anchor}
                  className="fill-gray-400 text-[9px]"
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const ProgressView: React.FC<ProgressViewProps> = ({
  state,
  onAnswer24hFlare,
  onDeleteSession,
}) => {
  const chronological = useMemo(
    () => [...state.sessions].sort((a, b) => a.completedAt - b.completedAt),
    [state.sessions]
  );
  const newestFirst = useMemo(() => [...chronological].reverse(), [chronological]);

  const weeklyMetrics = useMemo(
    () => computeWeeklyLoadMetrics(chronological, state.gppLogs),
    [chronological, state.gppLogs]
  );

  // Collect all loaded exercises with at least 1 valid logged e1RM (explicitly excluding bw/assisted)
  const loggedExercises = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const s of chronological) {
      for (const ex of s.exercises) {
        if (ex.loadType === 'bw' || ex.loadType === 'assisted') continue;
        const hasE1rm = ex.sets.some(
          (st) =>
            st.completed &&
            typeof st.e1rm === 'number' &&
            Number.isFinite(st.e1rm) &&
            st.e1rm > 0
        );
        if (!hasE1rm) continue;
        const cur = map.get(ex.exerciseId) ?? {
          id: ex.exerciseId,
          name: ex.exerciseName,
          count: 0,
        };
        cur.count += 1;
        map.set(ex.exerciseId, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [chronological]);

  const [selectedExId, setSelectedExId] = useState<string>('');
  const activeExId =
    loggedExercises.find((e) => e.id === selectedExId)?.id ??
    loggedExercises[0]?.id ??
    '';

  const allE1rmPoints: DataPoint[] = useMemo(() => {
    if (!activeExId) return [];
    const pts: DataPoint[] = [];
    for (const s of chronological) {
      for (const ex of s.exercises) {
        if (ex.exerciseId !== activeExId) continue;
        if (ex.loadType === 'bw' || ex.loadType === 'assisted') continue;
        const vals = ex.sets
          .filter(
            (st) =>
              st.completed &&
              typeof st.e1rm === 'number' &&
              Number.isFinite(st.e1rm) &&
              st.e1rm > 0
          )
          .map((st) => st.e1rm as number);
        if (vals.length > 0) {
          pts.push({
            label: `W${s.week}D${s.day}`,
            value: Math.max(...vals),
          });
        }
      }
    }
    return pts;
  }, [chronological, activeExId]);

  const e1rmPoints = useMemo(() => allE1rmPoints.slice(-18), [allE1rmPoints]);

  const painPoints: DataPoint[] = useMemo(
    () =>
      chronological.slice(-12).map((s) => ({
        label: `W${s.week}D${s.day}`,
        value: s.postPain,
        highlight: s.flare24h === 'flared' || !s.functionOk ? 'warn' : 'ok',
      })),
    [chronological]
  );

  const [activeTooltip, setActiveTooltip] = useState<
    'weekly_load' | 'load_balance' | null
  >(null);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null);

  const latestWeekMetric =
    weeklyMetrics.length > 0 ? weeklyMetrics[weeklyMetrics.length - 1] : null;
  const recent4 = newestFirst.slice(0, 4);
  const avgPainNum =
    recent4.length > 0
      ? recent4.reduce((sum, s) => sum + s.postPain, 0) / recent4.length
      : null;
  const avgPainRecent = avgPainNum !== null ? avgPainNum.toFixed(1) : '—';
  const avgPainColorClass =
    avgPainNum === null
      ? 'text-gray-400'
      : avgPainNum <= 3
      ? 'text-emerald-400'
      : avgPainNum <= 6
      ? 'text-amber-400'
      : 'text-rose-400';

  const latestAcwr = latestWeekMetric?.acwr ?? null;
  const acwrColorClass =
    latestAcwr === null
      ? 'text-gray-400'
      : latestAcwr < 0.8
      ? 'text-sky-400'
      : latestAcwr <= 1.3
      ? 'text-emerald-400'
      : latestAcwr > 1.5
      ? 'text-rose-400'
      : 'text-amber-400';
  const acwrLabel =
    latestAcwr === null
      ? 'Needs 3+ weeks'
      : latestAcwr < 0.8
      ? 'Light week (<0.8×)'
      : latestAcwr <= 1.3
      ? 'Sweet spot (0.8–1.3×)'
      : 'High spike (>1.3×)';

  const e1rmDelta =
    allE1rmPoints.length >= 2
      ? allE1rmPoints[allE1rmPoints.length - 1].value - allE1rmPoints[0].value
      : null;

  return (
    <div className="max-w-lg mx-auto px-4 pt-3 pb-28 space-y-4">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-rose-400">
          Rehab Dashboard
        </p>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">Progress</h1>
      </div>

      {/* Plain-English KPI Cards */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3.5 rounded-2xl bg-[#171a21] border border-[#2a303d]">
            <p className="text-[11px] font-semibold text-gray-400">Workouts</p>
            <p className="text-2xl font-extrabold text-white tnum mt-0.5">
              {state.sessions.length}
            </p>
            <p className="text-[11px] text-gray-500">
              Next: Wk {state.cursor.week} · Day {state.cursor.day}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#171a21] border border-[#2a303d]">
            <p className="text-[11px] font-semibold text-gray-400">Recent Back Pain</p>
            <p className={`text-2xl font-extrabold tnum mt-0.5 ${avgPainColorClass}`}>
              {avgPainRecent}
              {avgPainRecent !== '—' && <span className="text-sm text-gray-400"> /10</span>}
            </p>
            <p className="text-[11px] text-gray-500">Last 4 workouts</p>
          </div>

          <div
            className={`p-3.5 rounded-2xl bg-[#171a21] border transition ${
              activeTooltip === 'weekly_load'
                ? 'border-rose-500/50'
                : 'border-[#2a303d]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] font-semibold text-gray-400">Weekly Load</p>
              <button
                type="button"
                aria-label="What is Weekly Load?"
                aria-expanded={activeTooltip === 'weekly_load'}
                onClick={() =>
                  setActiveTooltip((cur) =>
                    cur === 'weekly_load' ? null : 'weekly_load'
                  )
                }
                className={`p-0.5 -m-0.5 rounded-full transition ${
                  activeTooltip === 'weekly_load'
                    ? 'text-rose-400'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-2xl font-extrabold text-white tnum mt-0.5">
              {latestWeekMetric ? latestWeekMetric.weeklyAu : '—'}
            </p>
            <p className="text-[11px] text-gray-500">Lifting + cardio</p>
          </div>

          <div
            className={`p-3.5 rounded-2xl bg-[#171a21] border transition ${
              activeTooltip === 'load_balance'
                ? 'border-rose-500/50'
                : 'border-[#2a303d]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] font-semibold text-gray-400">Load Balance</p>
              <button
                type="button"
                aria-label="What is Load Balance?"
                aria-expanded={activeTooltip === 'load_balance'}
                onClick={() =>
                  setActiveTooltip((cur) =>
                    cur === 'load_balance' ? null : 'load_balance'
                  )
                }
                className={`p-0.5 -m-0.5 rounded-full transition ${
                  activeTooltip === 'load_balance'
                    ? 'text-rose-400'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className={`text-2xl font-extrabold tnum mt-0.5 ${acwrColorClass}`}>
              {latestAcwr != null ? `${latestAcwr}×` : '—'}
            </p>
            <p className="text-[11px] text-gray-500">{acwrLabel}</p>
          </div>
        </div>

        {/* Plain-English Tap Tooltip */}
        {activeTooltip && (
          <div
            role="note"
            className="px-3.5 py-2.5 rounded-2xl bg-[#131722] border border-[#2f374a] flex items-start justify-between gap-2.5"
          >
            <p className="text-xs text-gray-200 leading-relaxed">
              {activeTooltip === 'weekly_load' ? (
                <>
                  <span className="font-bold text-white">Weekly Load:</span> Minutes ×
                  Effort across your lifting and off-day cardio this week.
                </>
              ) : (
                <>
                  <span className="font-bold text-white">Load Balance:</span> This week
                  vs. your 4-week average — 0.8–1.3× is the sweet spot.
                </>
              )}
            </p>
            <button
              type="button"
              onClick={() => setActiveTooltip(null)}
              aria-label="Close explanation"
              className="p-1 -mr-1 -mt-0.5 rounded-lg text-gray-400 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Strength Trend Card */}
      <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-rose-400" />
            <h2 className="text-sm font-bold text-white">Strength Trend</h2>
          </div>
          {e1rmDelta !== null && (
            <span
              className={`text-xs font-bold px-2 py-0.5 rounded-full tnum ${
                e1rmDelta >= 0
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {e1rmDelta >= 0 ? `+${e1rmDelta}` : e1rmDelta} lb
            </span>
          )}
        </div>

        {loggedExercises.length > 0 && (
          <select
            aria-label="Select exercise for Strength Trend"
            value={activeExId}
            onChange={(e) => setSelectedExId(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#20242e] border border-[#2f3646] text-base font-semibold text-white focus:outline-none focus:border-rose-500"
          >
            {loggedExercises.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.count} {ex.count === 1 ? 'workout' : 'workouts'})
              </option>
            ))}
          </select>
        )}

        <MiniLineChart points={e1rmPoints} stroke="#e11d48" unit=" lb" />
      </section>

      {/* Back Pain Trend Card */}
      <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">Back Pain Trend</h2>
          </div>
          <span className="text-[10px] text-gray-400">Amber dot = flare / limited</span>
        </div>

        <MiniLineChart
          points={painPoints}
          stroke="#10b981"
          unit="/10"
          minY={0}
          maxY={10}
        />
      </section>

      {/* Weekly Load Summary */}
      {weeklyMetrics.length > 0 && (
        <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-2.5">
          <h2 className="text-sm font-bold text-white">Weekly Load History</h2>
          <div className="divide-y divide-[#242a38] text-xs">
            {[...weeklyMetrics].reverse().map((w) => {
              const rowAcwrColor =
                w.acwr == null
                  ? 'text-gray-400'
                  : w.acwr < 0.8
                  ? 'text-sky-400'
                  : w.acwr <= 1.3
                  ? 'text-emerald-400'
                  : w.acwr > 1.5
                  ? 'text-rose-400'
                  : 'text-amber-400';

              return (
                <div
                  key={w.weekKey}
                  className="py-2.5 flex items-center justify-between gap-2 tnum"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-white truncate">Wk of {w.weekLabel}</p>
                    <p className="text-[11px] text-gray-400">
                      {w.sessionsCount} {w.sessionsCount === 1 ? 'workout' : 'workouts'} ·{' '}
                      {w.gppCount} cardio
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-gray-300">{safeLocaleNum(w.totalTonnage)} lb</span>
                    <span className="text-rose-300 font-semibold">Load {w.weeklyAu}</span>
                    <span className={`w-11 text-right font-semibold ${rowAcwrColor}`}>
                      {w.acwr != null ? `${w.acwr}×` : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Session History */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-bold text-white px-1">
          Workout History ({newestFirst.length})
        </h2>
        {newestFirst.length === 0 ? (
          <div className="p-6 rounded-3xl bg-[#171a21] border border-[#2a303d] text-center text-xs text-gray-400">
            No workouts logged yet. Start your first workout from the Today tab!
          </div>
        ) : (
          newestFirst.map((s: CompletedSession) => {
            const expanded = expandedSessionId === s.sessionId;
            const isConfirmingDelete = confirmDeleteSessionId === s.sessionId;
            const isHome = s.location === 'home';

            return (
              <div
                key={s.sessionId}
                className="rounded-3xl bg-[#171a21] border border-[#2a303d] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteSessionId(null);
                    setExpandedSessionId(expanded ? null : s.sessionId);
                  }}
                  className="w-full p-4 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-rose-400">
                        Wk {s.week} · Day {s.day}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isHome
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-[#20242e] text-gray-300'
                        }`}
                      >
                        {isHome ? (
                          <>
                            <Home className="w-2.5 h-2.5" />
                            Home
                          </>
                        ) : (
                          <>
                            <Dumbbell className="w-2.5 h-2.5" />
                            Gym
                          </>
                        )}
                      </span>
                      <span className="text-[11px] text-gray-500">
                        {new Date(s.completedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-white truncate mt-1">{s.title}</p>
                    <p className="text-xs text-gray-400 tnum mt-0.5">
                      {s.durationMin} min · Effort {s.sessionRpe}/10 · Pain {s.postPain}/10 ·{' '}
                      {safeLocaleNum(s.totalTonnage)} lb
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {s.flare24h === 'flared' || !s.functionOk ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                    ) : s.flare24h === 'ok' ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    ) : null}
                    {expanded ? (
                      <ChevronUp className="w-4 h-4 text-gray-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-gray-400" />
                    )}
                  </div>
                </button>

                {expanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#242a38] space-y-3 bg-[#13161d]">
                    {s.exercises
                      .filter((ex) => ex.sets.some((st) => st.completed))
                      .map((ex, idx) => (
                        <div key={`${ex.slotId}-${idx}`} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="text-xs font-bold text-white truncate">
                                {ex.exerciseName}
                              </p>
                              {ex.loadType === 'assisted' && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-sky-500/15 text-sky-300 shrink-0">
                                  Assist
                                </span>
                              )}
                            </div>
                            {ex.painFlag && (
                              <span className="text-[10px] font-bold text-amber-300 shrink-0">
                                Irritation flagged
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {ex.sets
                              .filter((st) => st.completed)
                              .map((st) => (
                                <span
                                  key={st.id}
                                  className="px-2 py-1 rounded-lg bg-[#20242e] text-[11px] text-gray-200 tnum"
                                >
                                  {formatSetWeightLabel(st.weight, ex.loadType)} × {st.reps} @
                                  {formatRpe(st.rpe)}
                                </span>
                              ))}
                          </div>
                        </div>
                      ))}

                    {s.notes && (
                      <p className="text-xs text-gray-300 italic">“{s.notes}”</p>
                    )}

                    {/* Allow answering/updating 24h status directly */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#242a38]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-gray-400">24h check:</span>
                        <button
                          type="button"
                          onClick={() => onAnswer24hFlare(s.sessionId, 'ok')}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                            s.flare24h === 'ok'
                              ? 'bg-emerald-500 text-black'
                              : 'bg-[#20242e] text-gray-300'
                          }`}
                        >
                          OK
                        </button>
                        <button
                          type="button"
                          onClick={() => onAnswer24hFlare(s.sessionId, 'flared')}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                            s.flare24h === 'flared'
                              ? 'bg-amber-500 text-black'
                              : 'bg-[#20242e] text-gray-300'
                          }`}
                        >
                          Flared
                        </button>
                      </div>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSessionId(null)}
                            className="px-2 py-1 rounded-lg bg-[#20242e] text-xs font-semibold text-gray-300 active:scale-95"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSession(s.sessionId);
                              setConfirmDeleteSessionId(null);
                              setExpandedSessionId(null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 text-xs font-bold text-white active:scale-95"
                          >
                            Confirm?
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSessionId(s.sessionId)}
                          className="p-1.5 rounded-lg text-gray-500 hover:text-rose-400 inline-flex items-center gap-1 text-xs shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
};
