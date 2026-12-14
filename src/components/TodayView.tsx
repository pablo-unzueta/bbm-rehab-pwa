import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Dumbbell,
  Home,
  Play,
  ShieldCheck,
  Timer,
  X,
} from 'lucide-react';
import type { AppState, CompletedSession, WorkoutLocation } from '../types';
import { getDayPrescription, getGppForWeek } from '../data/program';
import { getExerciseById } from '../data/exercises';
import {
  findPending24hCheckSession,
  getOverrideKey,
} from '../utils/workoutFactory';

export interface TodayViewProps {
  state: AppState;
  isOnline?: boolean;
  onSetLocation?: (loc: WorkoutLocation) => void;
  onStartNextWorkout: () => void;
  onResumeDraft: () => void;
  onDiscardDraft?: () => void;
  onAnswer24hFlare: (sessionId: string, status: 'ok' | 'flared' | 'dismissed') => void;
  onOpenGpp: () => void;
  onOpenProgram?: () => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  state,
  onSetLocation,
  onStartNextWorkout,
  onResumeDraft,
  onDiscardDraft,
  onAnswer24hFlare,
  onOpenGpp,
}) => {
  const { cursor, activeDraft, sessions, gppLogs, settings } = state;
  const location: WorkoutLocation = state.location === 'home' ? 'home' : 'gym';
  const displayedLocation: WorkoutLocation = activeDraft
    ? activeDraft.location === 'home'
      ? 'home'
      : 'gym'
    : location;

  const nextDay = getDayPrescription(cursor.week, cursor.day, location);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [locationSwitchWarning, setLocationSwitchWarning] = useState(false);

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
      setLocationSwitchWarning(false);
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

  // Build plain, numbered core exercise lines (combining Phase 1 superset pairs onto one line)
  const previewExerciseLines = useMemo(() => {
    const coreSlots = nextDay.slots.filter((s) => !s.isBonus);
    const slotById = new Map(coreSlots.map((s) => [s.slotId, s]));
    const visited = new Set<string>();

    const resolveName = (slotId: string, defaultExerciseId: string) => {
      const locKey = getOverrideKey(location, nextDay.phase, slotId);
      const legacyKey = `p${nextDay.phase}:${slotId}`;
      const exId =
        settings.phaseExerciseOverrides[locKey] ||
        (location === 'gym' ? settings.phaseExerciseOverrides[legacyKey] : undefined) ||
        defaultExerciseId;
      return getExerciseById(exId, settings.customExercises).name;
    };

    const lines: Array<{ key: string; name: string }> = [];
    for (const slot of coreSlots) {
      if (visited.has(slot.slotId)) continue;
      visited.add(slot.slotId);
      const primaryName = resolveName(slot.slotId, slot.defaultExerciseId);

      if (slot.isSupersetPair && slot.pairedSlotId) {
        const partner = slotById.get(slot.pairedSlotId);
        if (partner && !visited.has(partner.slotId)) {
          visited.add(partner.slotId);
          const partnerName = resolveName(partner.slotId, partner.defaultExerciseId);
          lines.push({
            key: `${slot.slotId}-${partner.slotId}`,
            name: `${primaryName} & ${partnerName}`,
          });
          continue;
        }
      }

      lines.push({ key: slot.slotId, name: primaryName });
    }
    return lines;
  }, [
    nextDay,
    location,
    settings.phaseExerciseOverrides,
    settings.customExercises,
  ]);

  // Current week GPP completion summary
  const weekGpp = useMemo(
    () => getGppForWeek(cursor.week, location),
    [cursor.week, location]
  );
  const weekGppLogs = useMemo(
    () => gppLogs.filter((g) => g.week === cursor.week),
    [gppLogs, cursor.week]
  );
  const gppTargetTotal = weekGpp.reduce((sum, g) => sum + g.targetPerWeek, 0);
  const gppDoneTotal = weekGpp.reduce((sum, g) => {
    const count = weekGppLogs.filter((l) => l.prescriptionId === g.id).length;
    return sum + Math.min(count, g.targetPerWeek);
  }, 0);
  const gppAllDone = gppTargetTotal > 0 && gppDoneTotal >= gppTargetTotal;

  const handleSelectLocation = (nextLoc: WorkoutLocation) => {
    if (activeDraft) {
      if (nextLoc !== displayedLocation) {
        setLocationSwitchWarning(true);
      }
      return;
    }
    setLocationSwitchWarning(false);
    if (nextLoc !== location) {
      onSetLocation?.(nextLoc);
    }
  };

  const activeDraftLoggedSets = activeDraft
    ? activeDraft.exercises.reduce(
        (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
        0
      )
    : 0;

  const activeDraftPrescription = activeDraft
    ? getDayPrescription(
        activeDraft.week,
        activeDraft.day,
        activeDraft.location === 'home' ? 'home' : 'gym'
      )
    : null;

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-28 space-y-5">
      {/* Calm Header + 1-Tap Gym | Home Segmented Pill */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-3xl font-extrabold text-white tracking-tight">Today</h1>

          <div
            role="group"
            aria-label="Workout location"
            className="inline-flex items-center p-1 rounded-full bg-[#171a21] border border-[#2a303d]"
          >
            <button
              type="button"
              aria-pressed={displayedLocation === 'gym'}
              aria-disabled={Boolean(activeDraft && displayedLocation !== 'gym')}
              onClick={() => handleSelectLocation('gym')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition ${
                displayedLocation === 'gym'
                  ? 'bg-[#e11d48] text-white shadow-sm'
                  : activeDraft
                  ? 'text-gray-500'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              <Dumbbell className="w-3.5 h-3.5" />
              Gym
            </button>
            <button
              type="button"
              aria-pressed={displayedLocation === 'home'}
              aria-disabled={Boolean(activeDraft && displayedLocation !== 'home')}
              onClick={() => handleSelectLocation('home')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition ${
                displayedLocation === 'home'
                  ? 'bg-[#e11d48] text-white shadow-sm'
                  : activeDraft
                  ? 'text-gray-500'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              <Home className="w-3.5 h-3.5" />
              Home
            </button>
          </div>
        </div>

        {locationSwitchWarning && activeDraft && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-[#171a21] border border-amber-500/35 flex items-center justify-between gap-2">
            <p className="text-xs text-amber-200 leading-snug">
              Finish or discard your active{' '}
              {displayedLocation === 'home' ? 'Home' : 'Gym'} workout before switching.
            </p>
            <button
              type="button"
              onClick={() => setLocationSwitchWarning(false)}
              aria-label="Dismiss location notice"
              className="p-1 rounded-lg text-gray-400 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 24-Hour Back Check-In Banner (only when due) */}
      {pending24h && (
        <div className="p-4 rounded-3xl bg-gradient-to-br from-[#1f2433] to-[#171a21] border border-rose-500/40 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <Activity className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  24-Hour Back Check-In
                </p>
                <p className="text-sm text-gray-200 mt-0.5 leading-snug">
                  How is your back feeling after{' '}
                  <span className="font-semibold text-white">
                    Week {pending24h.week} Day {pending24h.day}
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
              Feels OK
            </button>
            <button
              type="button"
              onClick={() => onAnswer24hFlare(pending24h.sessionId, 'flared')}
              className="py-2.5 px-3 rounded-2xl bg-amber-500/20 border border-amber-500/60 text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95"
            >
              <AlertTriangle className="w-4 h-4" />
              Still Flared
            </button>
          </div>
        </div>
      )}

      {/* Calm Rehab Tip if the last session flared */}
      {recentFlareWarning && !pending24h && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-100 leading-relaxed">
            <span className="font-bold text-amber-300">Take it easy today:</span> Your
            last workout flared or felt limited. Use{' '}
            <span className="font-semibold text-white">Swap Exercise</span> to step down
            to a lighter move, or keep sets comfortable.
          </p>
        </div>
      )}

      {/* Resume Workout Card OR Hero Next Workout Card */}
      {activeDraft && activeDraftPrescription ? (
        <div className="p-5 rounded-3xl bg-gradient-to-br from-rose-950/50 via-[#171a21] to-[#171a21] border border-rose-500/50 space-y-5 shadow-xl">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300">
              Workout In Progress
            </span>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#11141b] border border-[#2a303d] text-[11px] font-semibold text-gray-300">
                {displayedLocation === 'home' ? (
                  <>
                    <Home className="w-3 h-3 text-sky-400" />
                    Home
                  </>
                ) : (
                  <>
                    <Dumbbell className="w-3 h-3 text-rose-400" />
                    Gym
                  </>
                )}
              </span>
              <span className="text-xs font-semibold text-gray-300 tnum">
                Wk {activeDraft.week} · Day {activeDraft.day}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <h2 className="text-xl font-extrabold text-white leading-snug">
              {activeDraftPrescription.title}
            </h2>
            <p className="text-sm text-gray-400">
              {activeDraftLoggedSets}{' '}
              {activeDraftLoggedSets === 1 ? 'set' : 'sets'} logged so far — pick up right
              where you left off.
            </p>
          </div>

          <button
            type="button"
            onClick={onResumeDraft}
            className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-bold text-base flex items-center justify-center gap-2 shadow-lg shadow-rose-950/60 active:scale-[0.99] transition"
          >
            <Play className="w-5 h-5 fill-current" />
            Resume Workout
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
        <section className="p-5 rounded-3xl bg-gradient-to-b from-[#1a1f2b] to-[#171a21] border border-[#2c3344] space-y-5 shadow-xl">
          {/* Top Metadata Row */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-wider text-rose-300">
              Phase {nextDay.phase} · Week {nextDay.week} · Day {nextDay.day}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#11141b] border border-[#2a303d] text-[11px] font-semibold text-gray-300">
                {location === 'home' ? (
                  <>
                    <Home className="w-3 h-3 text-sky-400" />
                    Home
                  </>
                ) : (
                  <>
                    <Dumbbell className="w-3 h-3 text-rose-400" />
                    Gym
                  </>
                )}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#11141b] border border-[#2a303d] text-[11px] font-semibold text-emerald-400 tnum">
                <Clock className="w-3 h-3" />~{nextDay.estimatedMinutes} min
              </span>
            </div>
          </div>

          {/* Clean Numbered Exercise List — Zero Clutter */}
          <ol className="space-y-3 py-1">
            {previewExerciseLines.map((item, idx) => (
              <li
                key={item.key}
                className="flex items-baseline gap-3 text-base font-semibold text-white leading-snug"
              >
                <span className="text-sm font-bold text-gray-500 tnum w-5 shrink-0">
                  {idx + 1}.
                </span>
                <span className="min-w-0">{item.name}</span>
              </li>
            ))}
          </ol>

          {/* Giant Crimson Start CTA */}
          <button
            type="button"
            onClick={onStartNextWorkout}
            className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-bold text-lg flex items-center justify-center gap-2.5 shadow-lg shadow-rose-950/60 active:scale-[0.99] transition"
          >
            <Play className="w-5 h-5 fill-current" />
            Start Workout
          </button>
        </section>
      )}

      {/* Compact Off-Day Cardio & Conditioning Button */}
      <button
        type="button"
        onClick={onOpenGpp}
        className="w-full px-4 py-4 rounded-3xl bg-[#171a21] border border-[#2a303d] hover:border-[#394154] flex items-center justify-between gap-3 text-left active:scale-[0.99] transition"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
              gppAllDone
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-[#20242e] text-rose-400'
            }`}
          >
            {gppAllDone ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <Timer className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">
              Off-Day Cardio &amp; Conditioning
            </p>
            <p className="text-xs text-gray-400 tnum mt-0.5">
              {gppDoneTotal}/{gppTargetTotal} done this week
              {state.activeGppTimer?.running ? ' · Timer running' : ''}
            </p>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-400 shrink-0" />
      </button>
    </div>
  );
};
