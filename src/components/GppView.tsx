import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  Zap,
} from 'lucide-react';
import type { AppState, GppLogEntry, GppPrescription } from '../types';
import { getGppForWeek, getPhaseForWeek } from '../data/program';
import { formatClock } from '../utils/pacing';
import {
  playEasyCue,
  playFinishChime,
  playSprintCue,
  unlockAudio,
} from '../utils/audio';

interface GppViewProps {
  state: AppState;
  onLogGpp: (entry: Omit<GppLogEntry, 'entryId' | 'completedAt' | 'synced'>) => void;
  onDeleteGpp: (entryId: string) => void;
}

interface ActiveTimerState {
  prescription: GppPrescription;
  running: boolean;
  elapsedBeforePauseSec: number;
  resumedAtMs: number | null;
  reps: number;
  rpe: number;
  notes: string;
}

function getHiitPhase(
  elapsedSec: number,
  cfg: NonNullable<GppPrescription['hiitConfig']>
): {
  stage: 'warmup' | 'sprint' | 'easy' | 'done';
  round: number;
  stageRemainingSec: number;
  totalSec: number;
} {
  const intervalLen = cfg.sprintSec + cfg.easySec;
  const totalSec = cfg.warmupSec + cfg.rounds * intervalLen;

  if (elapsedSec >= totalSec) {
    return { stage: 'done', round: cfg.rounds, stageRemainingSec: 0, totalSec };
  }
  if (elapsedSec < cfg.warmupSec) {
    return {
      stage: 'warmup',
      round: 0,
      stageRemainingSec: Math.ceil(cfg.warmupSec - elapsedSec),
      totalSec,
    };
  }
  const intoIntervals = elapsedSec - cfg.warmupSec;
  const roundIdx = Math.floor(intoIntervals / intervalLen);
  const inRound = intoIntervals % intervalLen;
  if (inRound < cfg.sprintSec) {
    return {
      stage: 'sprint',
      round: roundIdx + 1,
      stageRemainingSec: Math.ceil(cfg.sprintSec - inRound),
      totalSec,
    };
  }
  return {
    stage: 'easy',
    round: roundIdx + 1,
    stageRemainingSec: Math.ceil(intervalLen - inRound),
    totalSec,
  };
}

export const GppView: React.FC<GppViewProps> = ({ state, onLogGpp, onDeleteGpp }) => {
  const currentWeek = state.cursor.week;
  const currentPhase = getPhaseForWeek(currentWeek);
  const prescriptions = useMemo(() => getGppForWeek(currentWeek), [currentWeek]);
  const weekLogs = useMemo(
    () =>
      state.gppLogs
        .filter((g) => g.week === currentWeek)
        .sort((a, b) => b.completedAt - a.completedAt),
    [state.gppLogs, currentWeek]
  );

  const [timer, setTimer] = useState<ActiveTimerState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastStageRef = useRef<string>('');
  const finishAlertedRef = useRef(false);

  useEffect(() => {
    if (!timer || !timer.running) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [timer]);

  const elapsedSec = useMemo(() => {
    if (!timer) return 0;
    const live =
      timer.running && timer.resumedAtMs
        ? (nowMs - timer.resumedAtMs) / 1000
        : 0;
    return Math.max(0, timer.elapsedBeforePauseSec + live);
  }, [timer, nowMs]);

  const totalTargetSec = timer ? timer.prescription.durationMin * 60 : 0;
  const remainingSec = Math.max(0, Math.ceil(totalTargetSec - elapsedSec));

  const hiitInfo =
    timer?.prescription.timerMode === 'hiit' && timer.prescription.hiitConfig
      ? getHiitPhase(elapsedSec, timer.prescription.hiitConfig)
      : null;

  // Audio cues for HIIT transitions and timer completion
  useEffect(() => {
    if (!timer || !timer.running) return;
    if (hiitInfo) {
      const key = `${hiitInfo.stage}-${hiitInfo.round}`;
      if (lastStageRef.current && lastStageRef.current !== key) {
        if (hiitInfo.stage === 'sprint') {
          playSprintCue(state.settings.soundEnabled);
        } else if (hiitInfo.stage === 'easy') {
          playEasyCue(state.settings.soundEnabled);
        } else if (hiitInfo.stage === 'done') {
          playFinishChime(state.settings.soundEnabled);
        }
      }
      lastStageRef.current = key;
    } else if (remainingSec === 0 && !finishAlertedRef.current) {
      finishAlertedRef.current = true;
      playFinishChime(state.settings.soundEnabled);
    }
  }, [timer, hiitInfo, remainingSec, state.settings.soundEnabled]);

  const openTimerFor = (p: GppPrescription) => {
    unlockAudio();
    lastStageRef.current = '';
    finishAlertedRef.current = false;
    setNowMs(Date.now());
    setTimer({
      prescription: p,
      running: false,
      elapsedBeforePauseSec: 0,
      resumedAtMs: null,
      reps: 0,
      rpe: p.timerMode === 'hiit' ? 9 : 7,
      notes: p.suggestedExercises?.[0] ?? '',
    });
  };

  const toggleRun = () => {
    if (!timer) return;
    unlockAudio();
    const now = Date.now();
    setNowMs(now);
    if (timer.running) {
      setTimer({
        ...timer,
        running: false,
        elapsedBeforePauseSec: elapsedSec,
        resumedAtMs: null,
      });
    } else {
      setTimer({
        ...timer,
        running: true,
        resumedAtMs: now,
      });
    }
  };

  const skipHiitWarmup = () => {
    if (!timer?.prescription.hiitConfig) return;
    const now = Date.now();
    setNowMs(now);
    lastStageRef.current = 'warmup-0';
    setTimer({
      ...timer,
      elapsedBeforePauseSec: timer.prescription.hiitConfig.warmupSec,
      resumedAtMs: timer.running ? now : null,
    });
  };

  const handleSaveTimerLog = () => {
    if (!timer) return;
    const loggedMins = Math.max(
      1,
      Math.round(elapsedSec > 30 ? elapsedSec / 60 : timer.prescription.durationMin)
    );
    onLogGpp({
      phase: currentPhase,
      week: currentWeek,
      prescriptionId: timer.prescription.id,
      category: timer.prescription.category,
      title: timer.prescription.title,
      durationMin: loggedMins,
      totalReps:
        timer.prescription.timerMode === 'amrap' || timer.reps > 0
          ? timer.reps
          : undefined,
      rpe: timer.rpe,
      notes: timer.notes.trim(),
    });
    setTimer(null);
  };

  const getBestAmrapReps = (prescriptionId: string): number | null => {
    const matches = state.gppLogs
      .filter((g) => g.prescriptionId === prescriptionId && (g.totalReps ?? 0) > 0)
      .map((g) => g.totalReps as number);
    return matches.length > 0 ? Math.max(...matches) : null;
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-3 pb-28 space-y-4">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest text-rose-400">
          Phase {currentPhase} · Week {currentWeek} · Non-Lifting Days
        </p>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">
          Express GPP &amp; Timers
        </h1>
        <p className="text-xs text-gray-400 mt-1">
          Sized to finish inside 30 min (20–25m LISS, 4m+16m HIIT, 6m AMRAPs per BBM’s time-crunch guide).
        </p>
      </div>

      {/* Active Interactive GPP Timer Panel */}
      {timer && (
        <section
          className={`p-5 rounded-3xl border space-y-4 shadow-xl transition-colors ${
            hiitInfo?.stage === 'sprint'
              ? 'bg-rose-950/60 border-rose-500'
              : hiitInfo?.stage === 'easy'
              ? 'bg-emerald-950/40 border-emerald-500/60'
              : 'bg-[#171a21] border-rose-500/50'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                {hiitInfo
                  ? hiitInfo.stage === 'warmup'
                    ? 'HIIT · Easy Warm-Up (4 min)'
                    : hiitInfo.stage === 'sprint'
                    ? `HIIT · Round ${hiitInfo.round}/${timer.prescription.hiitConfig?.rounds} · SPRINT!`
                    : hiitInfo.stage === 'easy'
                    ? `HIIT · Round ${hiitInfo.round}/${timer.prescription.hiitConfig?.rounds} · Easy Spin`
                    : 'HIIT Complete!'
                  : `${timer.prescription.title} · ${timer.prescription.rpeTarget}`}
              </span>
              <h2 className="text-lg font-bold text-white">{timer.prescription.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => setTimer(null)}
              className="text-xs font-semibold text-gray-400 px-2.5 py-1 rounded-lg bg-[#20242e]"
            >
              Close
            </button>
          </div>

          {/* Big Clock Readout */}
          <div className="text-center py-2">
            <p className="text-6xl font-black tracking-tight text-white tnum">
              {hiitInfo ? formatClock(hiitInfo.stageRemainingSec) : formatClock(remainingSec)}
            </p>
            <p className="text-xs text-gray-400 mt-1 tnum">
              {hiitInfo
                ? `Total remaining: ${formatClock(
                    Math.max(0, hiitInfo.totalSec - Math.floor(elapsedSec))
                  )}`
                : `Elapsed: ${formatClock(elapsedSec)} / ${formatClock(totalTargetSec)}`}
            </p>

            {hiitInfo?.stage === 'warmup' && (
              <button
                type="button"
                onClick={skipHiitWarmup}
                className="mt-2 px-3 py-1 rounded-full bg-[#20242e] border border-[#343c4e] text-[11px] font-semibold text-gray-300"
              >
                Skip Warm-Up → Round 1 Sprint
              </button>
            )}
          </div>

          {/* HIIT Round Dots */}
          {hiitInfo && timer.prescription.hiitConfig && (
            <div className="flex justify-center gap-1.5">
              {Array.from({ length: timer.prescription.hiitConfig.rounds }).map((_, i) => {
                const rNum = i + 1;
                const active = hiitInfo.round === rNum;
                const done = hiitInfo.round > rNum || hiitInfo.stage === 'done';
                return (
                  <span
                    key={rNum}
                    className={`h-2.5 rounded-full transition-all ${
                      active
                        ? 'w-6 bg-rose-500'
                        : done
                        ? 'w-2.5 bg-emerald-400'
                        : 'w-2.5 bg-[#2c3344]'
                    }`}
                  />
                );
              })}
            </div>
          )}

          {/* Timer Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleRun}
              className="flex-1 py-3.5 rounded-2xl bg-[#e11d48] text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-95"
            >
              {timer.running ? (
                <>
                  <Pause className="w-4 h-4 fill-current" /> Pause
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />{' '}
                  {elapsedSec > 0 ? 'Resume' : 'Start Timer'}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                lastStageRef.current = '';
                finishAlertedRef.current = false;
                setTimer({
                  ...timer,
                  running: false,
                  elapsedBeforePauseSec: 0,
                  resumedAtMs: null,
                });
              }}
              className="p-3.5 rounded-2xl bg-[#20242e] border border-[#2a303d] text-gray-300 active:scale-95"
              aria-label="Reset timer"
            >
              <RotateCcw className="w-5 h-5" />
            </button>
          </div>

          {/* AMRAP / Sets Rep Tally */}
          {(timer.prescription.timerMode === 'amrap' ||
            timer.prescription.timerMode === 'sets') && (
            <div className="p-3.5 rounded-2xl bg-[#101319] border border-[#262d3b] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-300">Total Reps Tally</span>
                <span className="text-2xl font-extrabold text-emerald-400 tnum">
                  {timer.reps} reps
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[-1, 1, 5, 10].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() =>
                      setTimer((prev) =>
                        prev ? { ...prev, reps: Math.max(0, prev.reps + delta) } : null
                      )
                    }
                    className="py-2.5 rounded-xl bg-[#20242e] text-xs font-bold text-white tnum active:scale-95"
                  >
                    {delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Exercise / Modality Note + RPE + Save */}
          <div className="space-y-2.5">
            {timer.prescription.suggestedExercises && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {timer.prescription.suggestedExercises.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setTimer({ ...timer, notes: ex })}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold shrink-0 border ${
                      timer.notes === ex
                        ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                        : 'bg-[#20242e] border-[#2a303d] text-gray-300'
                    }`}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}

            <input
              type="text"
              value={timer.notes}
              onChange={(e) => setTimer({ ...timer, notes: e.target.value })}
              placeholder="Modality / exercise / pin weight (e.g. Bike, Lat Pulldown 90 lb)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0f1115] border border-[#2a303d] text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-rose-500"
            />

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-400">Effort RPE</span>
              <div className="flex gap-1">
                {[6, 7, 8, 9, 10].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setTimer({ ...timer, rpe: v })}
                    className={`w-9 py-1.5 rounded-lg text-xs font-bold tnum ${
                      timer.rpe === v
                        ? 'bg-[#e11d48] text-white'
                        : 'bg-[#20242e] text-gray-300'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveTimerLog}
              className="w-full py-3.5 rounded-2xl bg-emerald-500 text-black font-extrabold text-sm flex items-center justify-center gap-1.5 active:scale-[0.99]"
            >
              <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
              Log GPP Session
            </button>
          </div>
        </section>
      )}

      {/* Weekly GPP Prescription Cards */}
      <div className="space-y-3">
        {prescriptions.map((p) => {
          const doneCount = weekLogs.filter((l) => l.prescriptionId === p.id).length;
          const isComplete = doneCount >= p.targetPerWeek;
          const bestReps = p.timerMode === 'amrap' ? getBestAmrapReps(p.id) : null;

          return (
            <div
              key={p.id}
              className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {p.timerMode === 'hiit' ? (
                      <Zap className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : p.timerMode === 'amrap' ? (
                      <Flame className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : (
                      <Timer className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <h3 className="text-base font-bold text-white">{p.title}</h3>
                  </div>
                  <p className="text-xs text-gray-400 mt-1 leading-snug">{p.description}</p>
                  {bestReps !== null && (
                    <p className="text-[11px] font-semibold text-emerald-400 mt-1 tnum">
                      Best 6-min record: {bestReps} reps — try to beat it!
                    </p>
                  )}
                </div>

                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 tnum ${
                    isComplete
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-[#20242e] text-gray-300'
                  }`}
                >
                  {doneCount}/{p.targetPerWeek}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => openTimerFor(p)}
                  className="flex-1 py-2.5 rounded-2xl bg-[#e11d48] text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Open {p.durationMin}m Timer
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLogGpp({
                      phase: currentPhase,
                      week: currentWeek,
                      prescriptionId: p.id,
                      category: p.category,
                      title: p.title,
                      durationMin: p.durationMin,
                      rpe: p.timerMode === 'hiit' ? 9 : 7,
                      notes: 'Quick check-off',
                    })
                  }
                  className="px-3.5 py-2.5 rounded-2xl bg-[#20242e] border border-[#2f3646] text-xs font-bold text-gray-200 inline-flex items-center gap-1 active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Quick Log
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Logged GPP This Week */}
      {weekLogs.length > 0 && (
        <section className="space-y-2 pt-2">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Logged in Week {currentWeek}
          </p>
          {weekLogs.map((log) => (
            <div
              key={log.entryId}
              className="px-4 py-3 rounded-2xl bg-[#171a21] border border-[#2a303d] flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">{log.title}</p>
                <p className="text-xs text-gray-400 tnum">
                  {new Date(log.completedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}{' '}
                  · {log.durationMin}m · RPE {log.rpe}
                  {log.totalReps ? ` · ${log.totalReps} reps` : ''}
                  {log.notes ? ` · ${log.notes}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onDeleteGpp(log.entryId)}
                className="p-2 rounded-xl text-gray-500 hover:text-rose-400"
                aria-label="Delete GPP entry"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
