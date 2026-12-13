import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Play,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { AppState, CompletedSession } from '../types';
import { getDayPrescription, getGppForWeek, PHASE_META } from '../data/program';
import { getExerciseById, LOAD_TYPE_LABELS } from '../data/exercises';
import { findPending24hCheckSession } from '../utils/workoutFactory';

interface TodayViewProps {
  state: AppState;
  isOnline: boolean;
  onStartNextWorkout: () => void;
  onResumeDraft: () => void;
  onDiscardDraft?: () => void;
  onAnswer24hFlare: (sessionId: string, status: 'ok' | 'flared' | 'dismissed') => void;
  onOpenGpp: () => void;
  onOpenProgram: () => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  state,
  isOnline,
  onStartNextWorkout,
  onResumeDraft,
  onDiscardDraft,
  onAnswer24hFlare,
  onOpenGpp,
  onOpenProgram,
}) => {
  const { cursor, activeDraft, sessions, gppLogs, settings, syncQueue } = state;
  const nextDay = getDayPrescription(cursor.week, cursor.day);
  const phaseInfo = PHASE_META[nextDay.phase];

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Refresh clock whenever the PWA returns to foreground so overnight 24h check-in appears immediately
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!activeDraft) {
      setConfirmDiscard(false);
    }
  }, [activeDraft]);

  const pending24h = findPending24hCheckSession(sessions, nowMs);
  const latestSession: CompletedSession | null =
    sessions.length > 0
      ? [...sessions].sort((a, b) => b.completedAt - a.completedAt)[0]
      : null;

  const recentFlareWarning =
    latestSession &&
    (latestSession.flare24h === 'flared' || !latestSession.functionOk) &&
    nowMs - latestSession.completedAt < 5 * 24 * 60 * 60 * 1000;

  // Resolve displayed exercises with any phase overrides
  const previewCoreSlots = nextDay.slots
    .filter((s) => !s.isBonus)
    .map((slot) => {
      const key = `p${nextDay.phase}:${slot.slotId}`;
      const exId = settings.phaseExerciseOverrides[key] || slot.defaultExerciseId;
      const def = getExerciseById(exId, settings.customExercises);
      return { slot, def };
    });

  // Current week GPP completion counts
  const weekGpp = getGppForWeek(cursor.week);
  const weekGppLogs = gppLogs.filter((g) => g.week === cursor.week);

  return (
    <div className="max-w-lg mx-auto px-4 pt-3 pb-28 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-rose-400">
            BBM Low Back Rehab · 30m Express
          </p>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">Today</h1>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#171a21] border border-[#2a303d] text-[11px] font-semibold">
          {isOnline ? (
            <Cloud className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <CloudOff className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span className="text-gray-300">
            {syncQueue.length > 0
              ? `${syncQueue.length} queued`
              : settings.sheetsWebhookUrl
              ? 'Sheets Ready'
              : 'Offline Ready'}
          </span>
        </div>
      </div>

      {/* 24-Hour Follow-Up Banner (BBM Rule #2) */}
      {pending24h && (
        <div className="p-4 rounded-3xl bg-gradient-to-br from-[#1f2433] to-[#171a21] border border-rose-500/40 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <Activity className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  24-Hour Back Check-In (BBM Rule #2)
                </p>
                <p className="text-sm text-gray-200 mt-0.5 leading-snug">
                  How is your back feeling after{' '}
                  <span className="font-semibold text-white">
                    Wk {pending24h.week} Day {pending24h.day}
                  </span>
                  ?
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onAnswer24hFlare(pending24h.sessionId, 'dismissed')}
              aria-label="Dismiss 24-hour check-in"
              title="Dismiss"
              className="p-1.5 -mt-1 -mr-1 rounded-xl text-gray-400 hover:text-gray-200 hover:bg-[#242a38] transition shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onAnswer24hFlare(pending24h.sessionId, 'ok')}
              className="py-2.5 px-3 rounded-2xl bg-emerald-500/20 border border-emerald-500/60 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95"
            >
              <ShieldCheck className="w-4 h-4" />
              Back Feels OK
            </button>
            <button
              type="button"
              onClick={() => onAnswer24hFlare(pending24h.sessionId, 'flared')}
              className="py-2.5 px-3 rounded-2xl bg-amber-500/20 border border-amber-500/60 text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95"
            >
              <AlertTriangle className="w-4 h-4" />
              Still Flared (&gt;24h)
            </button>
          </div>
        </div>
      )}

      {/* Gentle BBM Modification Tip if recent session flared */}
      {recentFlareWarning && !pending24h && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-100 leading-snug">
            <span className="font-bold text-amber-300">Rehab Tip:</span> Your last session triggered a flare or limited function. Today, use the{' '}
            <span className="font-semibold text-white">Swap</span> icon to step down 1 notch on the threat ladder or keep RPE 1 point lighter.
          </p>
        </div>
      )}

      {/* Active Draft Resume Card OR Next Workout Hero Card */}
      {activeDraft ? (
        <div className="p-5 rounded-3xl bg-gradient-to-br from-rose-950/50 via-[#171a21] to-[#171a21] border border-rose-500/50 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300">
              Workout In Progress
            </span>
            <span className="text-xs text-gray-300 tnum">
              Wk {activeDraft.week} · Day {activeDraft.day}
            </span>
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-white">
              {getDayPrescription(activeDraft.week, activeDraft.day).title}
            </h2>
            <p className="text-xs text-gray-400 mt-1">
              {activeDraft.exercises.reduce(
                (s, e) => s + e.sets.filter((x) => x.completed).length,
                0
              )}{' '}
              sets logged so far — pick up right where you left off.
            </p>
          </div>
          <button
            type="button"
            onClick={onResumeDraft}
            className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-bold text-base flex items-center justify-center gap-2 shadow-lg shadow-rose-950/60 active:scale-[0.99]"
          >
            <Play className="w-5 h-5 fill-current" />
            Resume Active Workout
          </button>

          {onDiscardDraft &&
            (!confirmDiscard ? (
              <button
                type="button"
                onClick={() => setConfirmDiscard(true)}
                className="w-full py-1.5 text-xs font-semibold text-gray-400 hover:text-rose-300 transition"
              >
                Discard Draft
              </button>
            ) : (
              <div className="p-3 rounded-2xl bg-[#11141a] border border-rose-500/40 space-y-2">
                <p className="text-xs font-semibold text-rose-200 text-center">
                  Discard Draft? Unsaved sets in this workout will be lost.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                    className="py-2 rounded-xl bg-[#20242e] text-xs font-bold text-gray-300 active:scale-95"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDiscard(false);
                      onDiscardDraft();
                    }}
                    className="py-2 rounded-xl bg-rose-600 text-xs font-bold text-white active:scale-95"
                  >
                    Discard Draft?
                  </button>
                </div>
              </div>
            ))}
        </div>
      ) : (
        <div className="p-5 rounded-3xl bg-gradient-to-b from-[#1a1f2b] to-[#171a21] border border-[#2c3344] space-y-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-300">
                <Sparkles className="w-3 h-3" />
                Phase {nextDay.phase} · Week {nextDay.week} · Day {nextDay.day}
              </span>
              <h2 className="text-xl font-extrabold text-white mt-2 leading-tight">
                {nextDay.title}
              </h2>
            </div>
            <div className="px-2.5 py-1.5 rounded-xl bg-[#0f1115] border border-[#2a303d] flex items-center gap-1 text-xs font-bold text-emerald-400 shrink-0 tnum">
              <Clock className="w-3.5 h-3.5" />
              ~{nextDay.estimatedMinutes}m
            </div>
          </div>

          <p className="text-xs text-gray-400 leading-snug">{phaseInfo.goal}</p>

          {/* Compact Exercise Preview */}
          <div className="space-y-2">
            {previewCoreSlots.map(({ slot, def }) => (
              <div
                key={slot.slotId}
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-[#11141b] border border-[#232937]"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{def.name}</p>
                  <p className="text-[11px] text-gray-400 tnum">
                    {slot.sets.length} sets × {slot.sets[0].targetReps} reps · up to RPE{' '}
                    {Math.max(...slot.sets.map((s) => s.targetRpe))}
                  </p>
                </div>
                <span className="text-[10px] font-semibold px-2 py-1 rounded-lg bg-[#1d222e] text-gray-300 shrink-0">
                  {LOAD_TYPE_LABELS[def.loadType].short}
                </span>
              </div>
            ))}
          </div>

          {/* Primary Start CTA */}
          <button
            type="button"
            onClick={onStartNextWorkout}
            className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-bold text-base flex items-center justify-center gap-2 shadow-lg shadow-rose-950/60 active:scale-[0.99] transition"
          >
            <Play className="w-5 h-5 fill-current" />
            Start 30-Min Workout
          </button>

          <button
            type="button"
            onClick={onOpenProgram}
            className="w-full py-2 text-xs font-semibold text-gray-400 flex items-center justify-center gap-1 hover:text-gray-200"
          >
            <Calendar className="w-3.5 h-3.5" />
            Jump to a different Week or Day
          </button>
        </div>
      )}

      {/* This Week's Express GPP Strip */}
      <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              Week {cursor.week} Express GPP
            </p>
            <p className="text-xs text-gray-500">Non-lifting days · ≤25–30 min</p>
          </div>
          <button
            type="button"
            onClick={onOpenGpp}
            className="text-xs font-bold text-rose-400 inline-flex items-center gap-0.5 shrink-0"
          >
            Timers <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2">
          {weekGpp.map((g) => {
            const doneCount = weekGppLogs.filter((l) => l.prescriptionId === g.id).length;
            const complete = doneCount >= g.targetPerWeek;
            return (
              <button
                key={g.id}
                type="button"
                onClick={onOpenGpp}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-[#20242e] border border-[#2a303d] flex items-center justify-between gap-2 text-left active:scale-[0.99]"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{g.title}</p>
                  <p className="text-[11px] text-gray-400">
                    {g.durationMin} min · {g.rpeTarget}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-bold tnum shrink-0 flex items-center gap-1 ${
                    complete
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-[#171a21] text-gray-300 border border-[#2f3646]'
                  }`}
                >
                  {complete && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {doneCount}/{g.targetPerWeek}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Last Completed Session Snapshot */}
      {latestSession && (
        <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold uppercase tracking-wider text-gray-400">
              Last Completed
            </span>
            <span className="text-gray-400">
              {new Date(latestSession.completedAt).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-white">
                Wk {latestSession.week} · Day {latestSession.day} — {latestSession.title}
              </p>
              <p className="text-xs text-gray-400 mt-0.5 tnum">
                {latestSession.durationMin} min · sRPE {latestSession.sessionRpe} · AU{' '}
                {latestSession.sessionAu} · Pain {latestSession.postPain}/10
              </p>
            </div>
            <span
              className={`text-[10px] font-bold px-2 py-1 rounded-lg uppercase shrink-0 ${
                latestSession.flare24h === 'flared' || !latestSession.functionOk
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {latestSession.flare24h === 'flared'
                ? '24h Flare'
                : latestSession.flare24h === 'ok'
                ? '24h OK'
                : 'Logged'}
            </span>
          </div>
        </section>
      )}
    </div>
  );
};
