import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { AppState, CompletedSession } from '../types';
import { computeWeeklyLoadMetrics } from '../utils/pacing';
import { formatRpe } from '../utils/rpeMath';

interface ProgressViewProps {
  state: AppState;
  onAnswer24hFlare: (sessionId: string, status: 'ok' | 'flared') => void;
  onDeleteSession: (sessionId: string) => void;
}

interface DataPoint {
  label: string;
  value: number;
  highlight?: 'ok' | 'warn';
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
  const padR = 14;
  const padT = 16;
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

  return (
    <div className="bg-[#11141a] rounded-2xl border border-[#222836] p-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36 overflow-visible">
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
        {coords.map(({ x, y, pt }, idx) => (
          <g key={idx}>
            <circle
              cx={x}
              cy={y}
              r={4.2}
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
            {(idx === 0 || idx === coords.length - 1 || coords.length <= 6) && (
              <text
                x={x}
                y={height - 6}
                textAnchor="middle"
                className="fill-gray-400 text-[9px]"
              >
                {pt.label}
              </text>
            )}
          </g>
        ))}

        {/* Latest value tag */}
        {coords.length > 0 && (
          <text
            x={coords[coords.length - 1].x}
            y={Math.max(10, coords[coords.length - 1].y - 9)}
            textAnchor={coords.length === 1 ? 'middle' : 'end'}
            className="fill-white text-[10px] font-bold tnum"
          >
            {coords[coords.length - 1].pt.value}
            {unit}
          </text>
        )}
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
    () => computeWeeklyLoadMetrics(chronological),
    [chronological]
  );

  // Collect all exercises that have at least 1 logged e1RM
  const loggedExercises = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const s of chronological) {
      for (const ex of s.exercises) {
        const hasE1rm = ex.sets.some((st) => st.completed && st.e1rm && st.e1rm > 0);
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

  const e1rmPoints: DataPoint[] = useMemo(() => {
    if (!activeExId) return [];
    const pts: DataPoint[] = [];
    for (const s of chronological) {
      for (const ex of s.exercises) {
        if (ex.exerciseId !== activeExId) continue;
        const vals = ex.sets
          .filter((st) => st.completed && st.e1rm && st.e1rm > 0)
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

  const painPoints: DataPoint[] = useMemo(
    () =>
      chronological.slice(-12).map((s) => ({
        label: `W${s.week}D${s.day}`,
        value: s.postPain,
        highlight: s.flare24h === 'flared' || !s.functionOk ? 'warn' : 'ok',
      })),
    [chronological]
  );

  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  const latestWeekMetric =
    weeklyMetrics.length > 0 ? weeklyMetrics[weeklyMetrics.length - 1] : null;
  const recent4 = newestFirst.slice(0, 4);
  const avgPainRecent =
    recent4.length > 0
      ? (recent4.reduce((sum, s) => sum + s.postPain, 0) / recent4.length).toFixed(1)
      : '—';

  const e1rmDelta =
    e1rmPoints.length >= 2
      ? e1rmPoints[e1rmPoints.length - 1].value - e1rmPoints[0].value
      : null;

  return (
    <div className="max-w-lg mx-auto px-4 pt-3 pb-28 space-y-4">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-rose-400">
          Rehab Dashboard
        </p>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">Progress</h1>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-3.5 rounded-2xl bg-[#171a21] border border-[#2a303d]">
          <p className="text-[11px] font-semibold text-gray-400">Sessions Done</p>
          <p className="text-2xl font-extrabold text-white tnum mt-0.5">
            {state.sessions.length}
          </p>
          <p className="text-[11px] text-gray-500">
            Cursor: Wk {state.cursor.week} · Day {state.cursor.day}
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#171a21] border border-[#2a303d]">
          <p className="text-[11px] font-semibold text-gray-400">Avg Back Pain (Last 4)</p>
          <p className="text-2xl font-extrabold text-emerald-400 tnum mt-0.5">
            {avgPainRecent}
            {avgPainRecent !== '—' && <span className="text-sm text-gray-400"> /10</span>}
          </p>
          <p className="text-[11px] text-gray-500">Lower &amp; stable = winning</p>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#171a21] border border-[#2a303d]">
          <p className="text-[11px] font-semibold text-gray-400">Latest Week AU</p>
          <p className="text-2xl font-extrabold text-white tnum mt-0.5">
            {latestWeekMetric ? latestWeekMetric.weeklyAu : '—'}
          </p>
          <p className="text-[11px] text-gray-500">Minutes × sRPE</p>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#171a21] border border-[#2a303d]">
          <p className="text-[11px] font-semibold text-gray-400">ACWR Ratio</p>
          <p
            className={`text-2xl font-extrabold tnum mt-0.5 ${
              latestWeekMetric?.acwr === null || latestWeekMetric?.acwr === undefined
                ? 'text-gray-400'
                : latestWeekMetric.acwr > 1.35
                ? 'text-amber-400'
                : 'text-emerald-400'
            }`}
          >
            {latestWeekMetric?.acwr ?? '—'}
          </p>
          <p className="text-[11px] text-gray-500">
            {latestWeekMetric?.acwr
              ? latestWeekMetric.acwr > 1.35
                ? 'High load spike'
                : 'Sweet spot (0.8–1.3)'
              : 'Needs 3+ weeks'}
          </p>
        </div>
      </div>

      {/* e1RM Trend Card */}
      <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-rose-400" />
            <h2 className="text-sm font-bold text-white">Estimated 1RM Trend</h2>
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
            value={activeExId}
            onChange={(e) => setSelectedExId(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#20242e] border border-[#2f3646] text-xs font-semibold text-white focus:outline-none focus:border-rose-500"
          >
            {loggedExercises.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.count} {ex.count === 1 ? 'session' : 'sessions'})
              </option>
            ))}
          </select>
        )}

        <MiniLineChart points={e1rmPoints} stroke="#e11d48" unit=" lb" />
      </section>

      {/* Low Back Pain Trend Card */}
      <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">Pain &amp; 24h Flare Trend</h2>
          </div>
          <span className="text-[10px] text-gray-400">Amber dot = 24h flare / limited</span>
        </div>

        <MiniLineChart
          points={painPoints}
          stroke="#10b981"
          unit="/10"
          minY={0}
          maxY={10}
        />
      </section>

      {/* Weekly Tonnage & AU Table */}
      {weeklyMetrics.length > 0 && (
        <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-2.5">
          <h2 className="text-sm font-bold text-white">Weekly Volume &amp; Workload</h2>
          <div className="divide-y divide-[#242a38] text-xs">
            {[...weeklyMetrics].reverse().map((w) => (
              <div
                key={w.week}
                className="py-2 flex items-center justify-between gap-2 tnum"
              >
                <span className="font-bold text-white">Week {w.week}</span>
                <span className="text-gray-400">{w.sessionsCount} sess</span>
                <span className="text-gray-300">{w.totalTonnage.toLocaleString()} lb</span>
                <span className="text-rose-300 font-semibold">AU {w.weeklyAu}</span>
                <span className="text-gray-400 w-12 text-right">
                  {w.acwr ? `${w.acwr}×` : '—'}
                </span>
              </div>
            ))}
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
            No workouts logged yet. Start your first 30-min session from the Today tab!
          </div>
        ) : (
          newestFirst.map((s: CompletedSession) => {
            const expanded = expandedSessionId === s.sessionId;
            return (
              <div
                key={s.sessionId}
                className="rounded-3xl bg-[#171a21] border border-[#2a303d] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedSessionId(expanded ? null : s.sessionId)}
                  className="w-full p-4 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-rose-400">
                        Wk {s.week} · Day {s.day}
                      </span>
                      <span className="text-[11px] text-gray-500">
                        {new Date(s.completedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-white truncate mt-0.5">{s.title}</p>
                    <p className="text-xs text-gray-400 tnum mt-0.5">
                      {s.durationMin}m · sRPE {s.sessionRpe} · Pain {s.postPain}/10 ·{' '}
                      {s.totalTonnage.toLocaleString()} lb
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
                      .map((ex) => (
                        <div key={ex.slotId} className="space-y-1">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-bold text-white">{ex.exerciseName}</p>
                            {ex.painFlag && (
                              <span className="text-[10px] font-bold text-amber-300">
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
                                  {st.weight ? `${st.weight} lb` : 'BW'} × {st.reps} @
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
                    <div className="flex items-center justify-between pt-2 border-t border-[#242a38]">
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

                      <button
                        type="button"
                        onClick={() => onDeleteSession(s.sessionId)}
                        className="p-1.5 rounded-lg text-gray-500 hover:text-rose-400 inline-flex items-center gap-1 text-xs"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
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
