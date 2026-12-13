import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  HelpCircle,
  Info,
  Plus,
  Scissors,
  Sparkles,
  Timer,
  AlertCircle,
  X,
} from 'lucide-react';
import type {
  ActiveWorkoutDraft,
  AppSettings,
  CompletedSession,
  ExerciseDef,
  LoggedSet,
  WorkoutExerciseLog,
} from '../types';
import { getDayPrescription } from '../data/program';
import { getExerciseById, LOAD_TYPE_LABELS } from '../data/exercises';
import {
  autoregulateRemainingSets,
  calculateE1RM,
  formatRpe,
  generateMachineWarmups,
  suggestTargetWeight,
} from '../utils/rpeMath';
import { computeLivePacing, formatClock } from '../utils/pacing';
import { getLatestE1rmForExercise, shouldPromptPhase1Gate } from '../utils/workoutFactory';
import { playFinishChime, playRestDoneChime, unlockAudio } from '../utils/audio';
import {
  FinishSessionSheet,
  FormCuesSheet,
  RpeGuideSheet,
  SwapExerciseSheet,
} from './WorkoutSheets';

const RPE_CHOICES = [4, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];

interface ActiveWorkoutViewProps {
  draft: ActiveWorkoutDraft;
  sessions: CompletedSession[];
  settings: AppSettings;
  onUpdateDraft: (next: ActiveWorkoutDraft) => void;
  onSaveOverride: (phase: number, slotId: string, exerciseId: string) => void;
  onAddCustomExercise: (ex: ExerciseDef) => void;
  onFinishSession: (payload: {
    durationMin: number;
    sessionRpe: number;
    postPain: number;
    functionOk: boolean;
    notes: string;
    phase1Decision?: 'repeat' | 'advance_phase2';
  }) => void;
  onExit: () => void;
}

export const ActiveWorkoutView: React.FC<ActiveWorkoutViewProps> = ({
  draft,
  sessions,
  settings,
  onUpdateDraft,
  onSaveOverride,
  onAddCustomExercise,
  onFinishSession,
  onExit,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editingSetKey, setEditingSetKey] = useState<string | null>(null);
  const [swapExIdx, setSwapExIdx] = useState<number | null>(null);
  const [cuesExercise, setCuesExercise] = useState<ExerciseDef | null>(null);
  const [showRpeGuide, setShowRpeGuide] = useState(false);
  const [showFinish, setShowFinish] = useState(false);
  const [overshootMap, setOvershootMap] = useState<Record<string, boolean>>({});

  // Timestamp-based floating rest timer (stays accurate when iPhone locks)
  const [restEndMs, setRestEndMs] = useState<number | null>(null);
  const [restTotalSec, setRestTotalSec] = useState<number>(75);
  const [restLabel, setRestLabel] = useState<string>('Rest');
  const restAlertedRef = useRef(false);
  const budgetAlertedRef = useRef(false);

  const prescription = useMemo(
    () => getDayPrescription(draft.week, draft.day),
    [draft.week, draft.day]
  );

  // Tick every 500ms when workout or rest timer is active
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  const pacing = useMemo(
    () => computeLivePacing(draft.exercises, draft.phase, draft.startedAt, nowMs),
    [draft.exercises, draft.phase, draft.startedAt, nowMs]
  );

  // Play chime when rest timer finishes
  const restRemainingSec = restEndMs ? Math.max(0, Math.ceil((restEndMs - nowMs) / 1000)) : 0;
  useEffect(() => {
    if (restEndMs && restRemainingSec === 0 && !restAlertedRef.current) {
      restAlertedRef.current = true;
      playRestDoneChime(settings.soundEnabled);
    }
  }, [restEndMs, restRemainingSec, settings.soundEnabled]);

  // Play subtle chime once when 30:00 budget is reached
  useEffect(() => {
    if (draft.startedAt && pacing.overtimeSec > 0 && !budgetAlertedRef.current) {
      budgetAlertedRef.current = true;
      playFinishChime(settings.soundEnabled);
    }
  }, [draft.startedAt, pacing.overtimeSec, settings.soundEnabled]);

  const ensureClockStarted = (base: ActiveWorkoutDraft): ActiveWorkoutDraft => {
    unlockAudio();
    if (base.startedAt) return base;
    return { ...base, startedAt: Date.now() };
  };

  const triggerRest = (seconds: number, label: string) => {
    restAlertedRef.current = false;
    setRestTotalSec(seconds);
    setRestLabel(label);
    setRestEndMs(Date.now() + seconds * 1000);
  };

  const adjustRest = (deltaSec: number) => {
    if (!restEndMs) return;
    const nextEnd = Math.max(Date.now() + 1000, restEndMs + deltaSec * 1000);
    setRestEndMs(nextEnd);
    setRestTotalSec((t) => Math.max(15, t + deltaSec));
    restAlertedRef.current = false;
  };

  const handleToggleWarmup = (exIdx: number, wuIdx: number) => {
    const started = ensureClockStarted(draft);
    const nextExercises = started.exercises.map((ex, i) => {
      if (i !== exIdx) return ex;
      const nextWarmups = ex.warmups.map((w, j) =>
        j === wuIdx ? { ...w, completed: !w.completed } : w
      );
      return { ...ex, warmups: nextWarmups };
    });

    const justCompleted = !draft.exercises[exIdx].warmups[wuIdx].completed;
    onUpdateDraft({ ...started, exercises: nextExercises });
    if (justCompleted) {
      triggerRest(30, 'Warm-Up Rest');
    }
  };

  const handleToggleSetComplete = (exIdx: number, setIdx: number) => {
    const started = ensureClockStarted(draft);
    const ex = started.exercises[exIdx];
    const targetSet = ex.sets[setIdx];
    const nowCompleted = !targetSet.completed;

    let updatedSets: LoggedSet[] = ex.sets.map((s, j) => {
      if (j !== setIdx) return s;
      const w = s.weight ?? (ex.loadType === 'bw' ? 0 : null);
      return {
        ...s,
        weight: w,
        completed: nowCompleted,
        skipped: false,
        e1rm: nowCompleted ? calculateE1RM(w, s.reps, s.rpe) : null,
      };
    });

    let overshot = false;
    if (nowCompleted) {
      const auto = autoregulateRemainingSets(updatedSets, setIdx, ex.loadType);
      updatedSets = auto.sets;
      overshot = auto.overshotTopRpe;
    }

    setOvershootMap((prev) => ({ ...prev, [ex.slotId]: overshot }));

    const nextExercises = started.exercises.map((item, i) =>
      i === exIdx ? { ...item, sets: updatedSets } : item
    );

    const nextDraft: ActiveWorkoutDraft = {
      ...started,
      exercises: nextExercises,
    };

    onUpdateDraft(nextDraft);
    setEditingSetKey(null);

    if (nowCompleted) {
      const nextPacing = computeLivePacing(
        nextExercises,
        draft.phase,
        nextDraft.startedAt,
        Date.now()
      );
      const restSec = ex.isSupersetPair ? 35 : nextPacing.recommendedRestSec;
      const label = ex.isSupersetPair
        ? 'Superset Switch'
        : nextPacing.restTrimmed
        ? 'Rest (Auto-Tightened)'
        : 'Rest';
      triggerRest(restSec, label);
    }
  };

  const handleEditSetField = (
    exIdx: number,
    setIdx: number,
    patch: Partial<Pick<LoggedSet, 'weight' | 'reps' | 'rpe' | 'skipped'>>
  ) => {
    const started = ensureClockStarted(draft);
    const nextExercises = started.exercises.map((ex, i) => {
      if (i !== exIdx) return ex;
      let nextSets = ex.sets.map((s, j) => {
        if (j !== setIdx) return s;
        const merged = { ...s, ...patch };
        if (patch.skipped) {
          merged.completed = false;
        }
        if (merged.completed) {
          merged.e1rm = calculateE1RM(merged.weight, merged.reps, merged.rpe);
        }
        return merged;
      });
      if (nextSets[setIdx].completed) {
        const auto = autoregulateRemainingSets(nextSets, setIdx, ex.loadType);
        nextSets = auto.sets;
      }
      return { ...ex, sets: nextSets };
    });
    onUpdateDraft({ ...started, exercises: nextExercises });
  };

  const handleAddSet = (exIdx: number) => {
    const ex = draft.exercises[exIdx];
    const last = ex.sets[ex.sets.length - 1];
    const newSet: LoggedSet = {
      id: `${ex.slotId}-extra-${Date.now()}`,
      setNumber: ex.sets.length + 1,
      targetReps: last?.targetReps ?? 8,
      targetRpe: last?.targetRpe ?? 7,
      weight: last?.weight ?? null,
      reps: last?.reps ?? 8,
      rpe: last?.targetRpe ?? 7,
      completed: false,
      suggestedWeight: last?.weight ?? null,
      e1rm: null,
    };
    const nextExercises = draft.exercises.map((item, i) =>
      i === exIdx ? { ...item, sets: [...item.sets, newSet] } : item
    );
    onUpdateDraft({ ...draft, exercises: nextExercises });
  };

  const handleTogglePainFlag = (exIdx: number) => {
    const nextExercises = draft.exercises.map((ex, i) =>
      i === exIdx ? { ...ex, painFlag: !ex.painFlag } : ex
    );
    onUpdateDraft({ ...draft, exercises: nextExercises });
  };

  const handleTrimOneSetForPace = () => {
    // Find the last core exercise with >= 2 unlogged sets and skip its final unlogged set
    const nextExercises = [...draft.exercises];
    for (let i = nextExercises.length - 1; i >= 0; i--) {
      const ex = nextExercises[i];
      if (ex.isBonus) continue;
      const unloggedIndices = ex.sets
        .map((s, idx) => (!s.completed && !s.skipped ? idx : -1))
        .filter((idx) => idx >= 0);
      if (unloggedIndices.length >= 2) {
        const dropIdx = unloggedIndices[unloggedIndices.length - 1];
        nextExercises[i] = {
          ...ex,
          sets: ex.sets.map((s, j) => (j === dropIdx ? { ...s, skipped: true } : s)),
        };
        onUpdateDraft({ ...draft, exercises: nextExercises });
        return;
      }
    }
  };

  const applyExerciseSwap = (
    exIdx: number,
    newDef: ExerciseDef,
    scope: 'session' | 'phase'
  ) => {
    const target = draft.exercises[exIdx];
    if (scope === 'phase') {
      onSaveOverride(draft.phase, target.slotId, newDef.id);
    }

    const latestE1rm = getLatestE1rmForExercise(newDef.id, sessions);
    const nextSets = target.sets.map((s) => {
      if (s.completed) return s;
      const suggested = suggestTargetWeight(
        latestE1rm,
        s.targetReps,
        s.targetRpe,
        newDef.loadType
      );
      return {
        ...s,
        suggestedWeight: suggested,
        weight: newDef.loadType === 'bw' ? 0 : suggested,
      };
    });

    const nextWarmups = generateMachineWarmups(
      nextSets[0]?.suggestedWeight ?? null,
      nextSets[0]?.targetReps ?? 8,
      draft.phase,
      newDef.loadType,
      target.isBonus,
      Boolean(target.isSupersetPair)
    );

    const nextExercises = draft.exercises.map((ex, i) =>
      i === exIdx
        ? {
            ...ex,
            exerciseId: newDef.id,
            exerciseName: newDef.name,
            loadType: newDef.loadType,
            warmups: nextWarmups,
            sets: nextSets,
          }
        : ex
    );
    onUpdateDraft({ ...draft, exercises: nextExercises });
  };

  const totalCompletedSets = draft.exercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
    0
  );

  const coreExercises = draft.exercises
    .map((ex, idx) => ({ ex, idx }))
    .filter((item) => !item.ex.isBonus);

  const bonusExercises = draft.exercises
    .map((ex, idx) => ({ ex, idx }))
    .filter((item) => item.ex.isBonus);

  const elapsedMinutes = Math.max(1, Math.round(pacing.elapsedSec / 60));

  const renderExerciseCard = (ex: WorkoutExerciseLog, exIdx: number) => {
    const def = getExerciseById(ex.exerciseId, settings.customExercises);
    const completedE1rms = ex.sets
      .filter((s) => s.completed && s.e1rm)
      .map((s) => s.e1rm as number);
    const bestSessionE1rm =
      completedE1rms.length > 0 ? Math.max(...completedE1rms) : null;
    const prevE1rm = getLatestE1rmForExercise(ex.exerciseId, sessions);

    return (
      <section
        key={`${ex.slotId}-${exIdx}`}
        className={`rounded-3xl bg-[#171a21] border overflow-hidden ${
          ex.painFlag ? 'border-amber-500/60' : 'border-[#2a303d]'
        }`}
      >
        {/* Exercise Header */}
        <div className="px-4 pt-4 pb-3 border-b border-[#242936]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
                  {ex.label}
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#20242e] text-gray-300 border border-[#2f3646]">
                  {LOAD_TYPE_LABELS[ex.loadType].short}
                </span>
              </div>
              <h2 className="text-lg font-bold text-white leading-tight mt-1">
                {ex.exerciseName}
              </h2>
              <div className="flex items-center gap-3 mt-1 text-[11px] text-gray-400 tnum">
                {bestSessionE1rm ? (
                  <span className="text-emerald-400 font-semibold">
                    Today e1RM: {bestSessionE1rm} lb
                  </span>
                ) : prevE1rm ? (
                  <span>Prev e1RM: {prevE1rm} lb</span>
                ) : (
                  <span>
                    {ex.loadType === 'bw'
                      ? 'Bodyweight movement'
                      : 'First time — pick comfortable start weight'}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setCuesExercise(def)}
                className="w-9 h-9 rounded-xl bg-[#20242e] border border-[#2a303d] text-gray-300 flex items-center justify-center active:scale-95"
                aria-label="Setup and form cues"
                title="Setup & Form Cues"
              >
                <Info className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSwapExIdx(exIdx)}
                className="w-9 h-9 rounded-xl bg-[#20242e] border border-[#2a303d] text-gray-300 flex items-center justify-center active:scale-95"
                aria-label="Swap exercise"
                title="Swap Exercise"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleTogglePainFlag(exIdx)}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center active:scale-95 transition ${
                  ex.painFlag
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-[#20242e] border-[#2a303d] text-gray-500'
                }`}
                aria-label="Flag back irritation"
                title="Flag if this bothered your back"
              >
                <AlertCircle className="w-4 h-4" />
              </button>
            </div>
          </div>

          {ex.painFlag && (
            <div className="mt-2.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2">
              <p className="text-[11px] text-amber-200 leading-snug">
                Irritation flagged — try stepping down 1 notch on the threat ladder or trimming load.
              </p>
              <button
                type="button"
                onClick={() => setSwapExIdx(exIdx)}
                className="shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-500 text-black"
              >
                Swap
              </button>
            </div>
          )}
        </div>

        {/* Express Pin/Sled Warm-Up Strip */}
        {ex.warmups.length > 0 && (
          <div className="px-4 py-2.5 bg-[#13161c] border-b border-[#242936] space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
              <Flame className="w-3 h-3 text-amber-400" />
              Express Pin/Sled Warm-Up (30s rest · excluded from e1RM)
            </p>
            <div className="flex flex-wrap gap-2">
              {ex.warmups.map((wu, wuIdx) => (
                <button
                  key={wu.id}
                  type="button"
                  onClick={() => handleToggleWarmup(exIdx, wuIdx)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border active:scale-95 transition tnum ${
                    wu.completed
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 line-through'
                      : 'bg-[#20242e] border-[#2e3545] text-gray-200'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-md flex items-center justify-center ${
                      wu.completed ? 'bg-emerald-500 text-black' : 'border border-gray-500'
                    }`}
                  >
                    {wu.completed && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  {wu.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Working Sets */}
        <div className="divide-y divide-[#222733]">
          {ex.sets.map((s, setIdx) => {
            const setKey = `${exIdx}-${setIdx}`;
            const isEditing = editingSetKey === setKey;

            if (s.skipped) {
              return (
                <div
                  key={s.id}
                  className="px-4 py-2.5 flex items-center justify-between bg-[#13161c]/70 text-xs text-gray-500"
                >
                  <span>
                    Set {s.setNumber} ({s.targetReps} @ RPE {formatRpe(s.targetRpe)}) — Skipped
                  </span>
                  <button
                    type="button"
                    onClick={() => handleEditSetField(exIdx, setIdx, { skipped: false })}
                    className="text-rose-400 font-semibold"
                  >
                    Restore
                  </button>
                </div>
              );
            }

            const weightLabel =
              ex.loadType === 'bw' && (!s.weight || s.weight === 0)
                ? 'BW'
                : s.weight !== null && s.weight > 0
                ? `${s.weight} lb`
                : ex.loadType === 'bw_plus'
                ? 'BW'
                : 'Set lb';

            return (
              <div key={s.id} className={s.completed ? 'bg-emerald-500/[0.06]' : ''}>
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  {/* Left: Set # & Target */}
                  <div className="w-16 shrink-0">
                    <p className="text-xs font-bold text-white">Set {s.setNumber}</p>
                    <p className="text-[11px] text-gray-400 tnum">
                      {s.targetReps} @ {formatRpe(s.targetRpe)}
                    </p>
                  </div>

                  {/* Middle: Tappable Weight, Reps, RPE pills */}
                  <div className="flex items-center gap-1.5 flex-1 justify-center">
                    <button
                      type="button"
                      onClick={() => setEditingSetKey(isEditing ? null : setKey)}
                      className={`min-w-[78px] px-2.5 py-2.5 rounded-xl text-sm font-bold tnum border active:scale-95 transition ${
                        isEditing
                          ? 'bg-rose-500/20 border-rose-500 text-white'
                          : s.weight === null && ex.loadType !== 'bw' && ex.loadType !== 'bw_plus'
                          ? 'bg-[#20242e] border-dashed border-gray-500 text-gray-400'
                          : 'bg-[#20242e] border-[#2f3646] text-white'
                      }`}
                    >
                      {s.suggestedWeight && s.weight === s.suggestedWeight && !s.completed ? (
                        <span className="inline-flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-rose-400" />
                          {weightLabel}
                        </span>
                      ) : (
                        weightLabel
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditingSetKey(isEditing ? null : setKey)}
                      className={`min-w-[44px] px-2 py-2.5 rounded-xl text-sm font-bold tnum border active:scale-95 ${
                        isEditing
                          ? 'bg-rose-500/20 border-rose-500 text-white'
                          : 'bg-[#20242e] border-[#2f3646] text-gray-200'
                      }`}
                    >
                      ×{s.reps}
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditingSetKey(isEditing ? null : setKey)}
                      className={`min-w-[52px] px-2 py-2.5 rounded-xl text-sm font-bold tnum border active:scale-95 ${
                        isEditing
                          ? 'bg-rose-500/20 border-rose-500 text-white'
                          : s.rpe !== s.targetRpe
                          ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                          : 'bg-[#20242e] border-[#2f3646] text-rose-300'
                      }`}
                    >
                      @{formatRpe(s.rpe)}
                    </button>
                  </div>

                  {/* Right: Big Thumb Confirm Button */}
                  <button
                    type="button"
                    onClick={() => handleToggleSetComplete(exIdx, setIdx)}
                    aria-label={`Complete set ${s.setNumber}`}
                    className={`w-12 h-11 rounded-2xl flex items-center justify-center shrink-0 active:scale-90 transition ${
                      s.completed
                        ? 'bg-emerald-500 text-black shadow-md shadow-emerald-950/60'
                        : 'bg-[#242a38] border border-[#363f54] text-gray-300 hover:border-rose-500'
                    }`}
                  >
                    <Check className="w-5 h-5 stroke-[2.75]" />
                  </button>
                </div>

                {/* Inline Zero-Friction Stepper Drawer */}
                {isEditing && (
                  <div className="px-4 pb-4 pt-2 bg-[#12151c] border-t border-[#242936] space-y-3">
                    {/* Weight stepper */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-semibold text-gray-400">
                          Weight ({LOAD_TYPE_LABELS[ex.loadType].short})
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {LOAD_TYPE_LABELS[ex.loadType].hint}
                        </span>
                      </div>
                      <div className="grid grid-cols-7 gap-1 items-center">
                        {[-10, -5, -2.5].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() =>
                              handleEditSetField(exIdx, setIdx, {
                                weight: Math.max(0, (s.weight ?? 0) + d),
                              })
                            }
                            className="py-2.5 rounded-xl bg-[#20242e] text-xs font-bold text-gray-200 tnum active:scale-95"
                          >
                            {d}
                          </button>
                        ))}
                        <input
                          type="number"
                          inputMode="decimal"
                          value={s.weight ?? ''}
                          placeholder="0"
                          onChange={(e) => {
                            const raw = e.target.value;
                            handleEditSetField(exIdx, setIdx, {
                              weight: raw === '' ? null : Math.max(0, Number(raw)),
                            });
                          }}
                          className="py-2.5 px-1 rounded-xl bg-[#0f1115] border border-rose-500/60 text-center text-sm font-bold text-white tnum focus:outline-none"
                        />
                        {[2.5, 5, 10].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() =>
                              handleEditSetField(exIdx, setIdx, {
                                weight: Math.max(0, (s.weight ?? 0) + d),
                              })
                            }
                            className="py-2.5 rounded-xl bg-[#20242e] text-xs font-bold text-gray-200 tnum active:scale-95"
                          >
                            +{d}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Reps stepper */}
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-gray-400">
                        Reps Completed (target {s.targetReps})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleEditSetField(exIdx, setIdx, {
                              reps: Math.max(1, s.reps - 1),
                            })
                          }
                          className="w-10 py-2 rounded-xl bg-[#20242e] font-bold text-sm text-gray-200 active:scale-95"
                        >
                          -1
                        </button>
                        <span className="w-8 text-center font-bold text-white tnum">
                          {s.reps}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleEditSetField(exIdx, setIdx, {
                              reps: s.reps + 1,
                            })
                          }
                          className="w-10 py-2 rounded-xl bg-[#20242e] font-bold text-sm text-gray-200 active:scale-95"
                        >
                          +1
                        </button>
                      </div>
                    </div>

                    {/* RPE horizontal strip */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-semibold text-gray-400">
                          Actual RPE (target @{formatRpe(s.targetRpe)})
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowRpeGuide(true)}
                          className="text-[11px] font-semibold text-rose-400 inline-flex items-center gap-1"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          RPE Guide
                        </button>
                      </div>
                      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                        {RPE_CHOICES.map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => handleEditSetField(exIdx, setIdx, { rpe: val })}
                            className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 tnum transition ${
                              s.rpe === val
                                ? 'bg-[#e11d48] text-white'
                                : 'bg-[#20242e] text-gray-300 border border-[#2a303d]'
                            }`}
                          >
                            @{formatRpe(val)}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Row Actions */}
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          handleEditSetField(exIdx, setIdx, { skipped: true });
                          setEditingSetKey(null);
                        }}
                        className="text-xs font-semibold text-gray-400 hover:text-amber-300"
                      >
                        Skip Set
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSetComplete(exIdx, setIdx)}
                        className="px-4 py-2 rounded-xl bg-emerald-500 text-black text-xs font-bold flex items-center gap-1.5 active:scale-95"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                        {s.completed ? 'Update Set' : 'Log Set & Start Rest'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Overshoot tip */}
        {overshootMap[ex.slotId] && (
          <div className="mx-4 my-2.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-snug">
            Top RPE reached early — remaining target weights auto-adjusted down, or per BBM guide you can skip the final set and move on.
          </div>
        )}

        {/* Footer: + Add Set */}
        <div className="px-4 py-2.5 bg-[#13161c] border-t border-[#222733] flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleAddSet(exIdx)}
            className="text-xs font-semibold text-gray-300 inline-flex items-center gap-1.5 py-1 active:scale-95"
          >
            <Plus className="w-3.5 h-3.5 text-rose-400" />
            Add Set
          </button>
          <span className="text-[11px] text-gray-500 tnum">
            {ex.sets.filter((s) => s.completed).length}/{ex.sets.filter((s) => !s.skipped).length} done
          </span>
        </div>
      </section>
    );
  };

  return (
    <div className="min-h-screen bg-[#0f1115] pb-32">
      {/* Sticky 30:00 Pacing Header */}
      <header className="sticky top-0 z-30 bg-[#0f1115]/95 backdrop-blur-md border-b border-[#232836] safe-top">
        <div className="max-w-lg mx-auto px-4 py-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="p-2 -ml-1 rounded-xl bg-[#171a21] border border-[#2a303d] text-gray-300 active:scale-95"
            aria-label="Back to Today"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Center 30:00 Countdown Clock */}
          <button
            type="button"
            onClick={() => {
              if (!draft.startedAt) onUpdateDraft(ensureClockStarted(draft));
            }}
            className="flex flex-col items-center"
          >
            <div className="flex items-center gap-1.5">
              <Clock
                className={`w-4 h-4 ${
                  pacing.status === 'overtime'
                    ? 'text-rose-400'
                    : pacing.status === 'behind' || pacing.status === 'tight'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }`}
              />
              <span className="text-lg font-extrabold tracking-tight text-white tnum">
                {pacing.status === 'overtime'
                  ? `+${formatClock(pacing.overtimeSec)}`
                  : formatClock(pacing.remainingSec)}
              </span>
            </div>
            <span
              className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                pacing.status === 'idle'
                  ? 'bg-[#20242e] text-gray-400'
                  : pacing.status === 'on_pace'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : pacing.status === 'tight'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {pacing.status === 'idle'
                ? 'Tap Set or Here to Start 30:00'
                : pacing.status === 'on_pace'
                ? `On Pace · Rest ${formatClock(pacing.recommendedRestSec)}`
                : pacing.status === 'tight'
                ? `Tight · Rest ${formatClock(pacing.recommendedRestSec)}`
                : pacing.status === 'behind'
                ? `Behind · Rest ${formatClock(pacing.recommendedRestSec)}`
                : '30:00 Reached · Overtime'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowFinish(true)}
            className="px-3.5 py-2 rounded-xl bg-[#e11d48] text-white text-xs font-bold active:scale-95 shadow"
          >
            Finish
          </button>
        </div>

        {/* 30-Min Progress Bar */}
        <div className="h-1 w-full bg-[#1b202b]">
          <div
            className={`h-full transition-all duration-500 ${
              pacing.status === 'overtime'
                ? 'bg-rose-500'
                : pacing.status === 'behind'
                ? 'bg-amber-500'
                : 'bg-emerald-500'
            }`}
            style={{
              width: `${Math.min(100, (pacing.elapsedSec / 1800) * 100)}%`,
            }}
          />
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        {/* Session Meta Banner */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-rose-400">
              Phase {draft.phase} · Week {draft.week} · Day {draft.day}
            </p>
            <h1 className="text-base font-bold text-white">{prescription.title}</h1>
          </div>
          <button
            type="button"
            onClick={() => setShowRpeGuide(true)}
            className="px-3 py-1.5 rounded-xl bg-[#171a21] border border-[#2a303d] text-xs font-semibold text-gray-300 inline-flex items-center gap-1.5"
          >
            <HelpCircle className="w-3.5 h-3.5 text-rose-400" />
            RPE Guide
          </button>
        </div>

        {/* Dynamic Smart Pace Trim Nudge */}
        {pacing.suggestTrimSet && (
          <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-500/40 flex items-center justify-between gap-3">
            <div className="text-xs text-amber-100 leading-snug">
              <p className="font-bold text-amber-300">Tight for 30:00</p>
              <p>Rest is auto-trimmed to {formatClock(pacing.recommendedRestSec)}. Drop 1 repeat set to finish on time?</p>
            </div>
            <button
              type="button"
              onClick={handleTrimOneSetForPace}
              className="shrink-0 px-3 py-2 rounded-xl bg-amber-500 text-black text-xs font-bold inline-flex items-center gap-1.5 active:scale-95"
            >
              <Scissors className="w-3.5 h-3.5" />
              Trim 1 Set
            </button>
          </div>
        )}

        {/* Phase 1 Floor Superset Hint + Core Exercise Cards */}
        {coreExercises.map(({ ex, idx }, pos) => {
          const prevEx = pos > 0 ? coreExercises[pos - 1].ex : null;
          const showSupersetDivider = ex.isSupersetPair && (!prevEx || !prevEx.isSupersetPair);
          return (
            <React.Fragment key={`${ex.slotId}-${idx}`}>
              {showSupersetDivider && (
                <div className="px-3.5 py-2 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-300">
                    Floor Rehab Superset (~4 min)
                  </span>
                  <span className="text-[11px] text-gray-300">
                    Alternate A ↔ B · 35s between
                  </span>
                </div>
              )}
              {renderExerciseCard(ex, idx)}
            </React.Fragment>
          );
        })}

        {/* Collapsed "If Time Remains (Bonus)" Section */}
        {bonusExercises.length > 0 && (
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={() =>
                onUpdateDraft({ ...draft, bonusExpanded: !draft.bonusExpanded })
              }
              className={`w-full px-4 py-3.5 rounded-2xl border flex items-center justify-between transition ${
                pacing.bonusReady
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
                  : 'bg-[#171a21] border-[#2a303d] text-gray-300'
              }`}
            >
              <div className="text-left">
                <p className="text-xs font-bold uppercase tracking-wider">
                  {pacing.bonusReady
                    ? `${formatClock(pacing.remainingSec)} left · Bonus Unlocked!`
                    : 'If Time Remains (Optional Bonus)'}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {bonusExercises.map((b) => b.ex.exerciseName).join(' · ')}
                </p>
              </div>
              {draft.bonusExpanded ? (
                <ChevronUp className="w-5 h-5 shrink-0" />
              ) : (
                <ChevronDown className="w-5 h-5 shrink-0" />
              )}
            </button>

            {draft.bonusExpanded &&
              bonusExercises.map(({ ex, idx }) => renderExerciseCard(ex, idx))}
          </div>
        )}

        {/* Bottom Complete Session CTA */}
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setShowFinish(true)}
            className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-bold text-base shadow-lg shadow-rose-950/50 active:scale-[0.99] transition"
          >
            Finish Workout ({totalCompletedSets}{' '}
            {totalCompletedSets === 1 ? 'Set' : 'Sets'} Logged)
          </button>
        </div>
      </main>

      {/* Floating Rest Timer Pill */}
      {restEndMs && (
        <div className="fixed bottom-4 left-0 right-0 z-40 px-4 pointer-events-none safe-bottom">
          <div className="max-w-lg mx-auto pointer-events-auto rounded-2xl bg-[#1c212c]/95 backdrop-blur-md border border-[#343d52] shadow-2xl overflow-hidden">
            <div className="h-1 bg-[#2a3142]">
              <div
                className={`h-full transition-all duration-300 ${
                  restRemainingSec === 0 ? 'bg-emerald-400' : 'bg-[#e11d48]'
                }`}
                style={{
                  width: `${
                    restTotalSec > 0
                      ? Math.min(100, ((restTotalSec - restRemainingSec) / restTotalSec) * 100)
                      : 100
                  }%`,
                }}
              />
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Timer
                  className={`w-5 h-5 ${
                    restRemainingSec === 0 ? 'text-emerald-400 animate-pulse' : 'text-rose-400'
                  }`}
                />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    {restRemainingSec === 0 ? 'Rest Done — Next Set!' : restLabel}
                  </p>
                  <p
                    className={`text-xl font-extrabold leading-none tnum ${
                      restRemainingSec === 0 ? 'text-emerald-400' : 'text-white'
                    }`}
                  >
                    {formatClock(restRemainingSec)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => adjustRest(-15)}
                  className="px-2.5 py-2 rounded-xl bg-[#272e3d] text-xs font-bold text-gray-200 tnum active:scale-95"
                >
                  -15s
                </button>
                <button
                  type="button"
                  onClick={() => adjustRest(30)}
                  className="px-2.5 py-2 rounded-xl bg-[#272e3d] text-xs font-bold text-gray-200 tnum active:scale-95"
                >
                  +30s
                </button>
                <button
                  type="button"
                  onClick={() => setRestEndMs(null)}
                  className="p-2 rounded-xl bg-[#272e3d] text-gray-400 active:scale-95"
                  aria-label="Dismiss rest timer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modals / Sheets */}
      {swapExIdx !== null && (
        <SwapExerciseSheet
          open
          movementClass={draft.exercises[swapExIdx].movementClass}
          currentExerciseId={draft.exercises[swapExIdx].exerciseId}
          customExercises={settings.customExercises}
          onSelect={(ex, scope) => applyExerciseSwap(swapExIdx, ex, scope)}
          onCreateCustom={(ex, scope) => {
            onAddCustomExercise(ex);
            applyExerciseSwap(swapExIdx, ex, scope);
          }}
          onClose={() => setSwapExIdx(null)}
        />
      )}

      <FormCuesSheet exercise={cuesExercise} onClose={() => setCuesExercise(null)} />
      <RpeGuideSheet open={showRpeGuide} onClose={() => setShowRpeGuide(false)} />

      <FinishSessionSheet
        open={showFinish}
        defaultDurationMin={elapsedMinutes}
        week={draft.week}
        day={draft.day}
        setsCompleted={totalCompletedSets}
        showPhase1Gate={shouldPromptPhase1Gate(draft.week, draft.day)}
        onSave={(payload) => {
          setShowFinish(false);
          setRestEndMs(null);
          onFinishSession(payload);
        }}
        onClose={() => setShowFinish(false)}
      />
    </div>
  );
};
