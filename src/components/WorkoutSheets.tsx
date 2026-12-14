import React, { useEffect, useId, useRef, useState } from 'react';
import {
  X,
  ExternalLink,
  Check,
  Plus,
  AlertTriangle,
  ShieldCheck,
  ArrowRight,
  RotateCcw,
  Info,
  ArrowLeftRight,
  AlertCircle,
  Undo2,
  SkipForward,
  Home,
  Building2,
  Flag,
} from 'lucide-react';
import type {
  ExerciseDef,
  LoadType,
  MovementClass,
  WorkoutLocation,
} from '../types';
import {
  getThreatLadder,
  LOAD_TYPE_LABELS,
  MOVEMENT_CLASS_LABELS,
} from '../data/exercises';
import { BBM_RPE_GUIDE, BBM_TWO_RULES } from '../data/program';

let activeScrollLocks = 0;
let savedBodyOverflow = '';

function useModalSheet(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    if (typeof document !== 'undefined') {
      if (activeScrollLocks === 0) {
        savedBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
      }
      activeScrollLocks += 1;
    }

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (typeof document !== 'undefined') {
        activeScrollLocks = Math.max(0, activeScrollLocks - 1);
        if (activeScrollLocks === 0) {
          document.body.style.overflow = savedBodyOverflow;
        }
      }
    };
  }, [isOpen]);
}

const CUSTOM_LOAD_TYPES: LoadType[] = [
  'stack',
  'plates_added',
  'db_per_hand',
  'bw',
  'bw_plus',
  'assisted',
];

export interface SwapSheetProps {
  open: boolean;
  movementClass: MovementClass;
  currentExerciseId: string;
  customExercises: ExerciseDef[];
  location?: WorkoutLocation;
  onSelect: (exercise: ExerciseDef, scope: 'session' | 'phase') => void;
  onCreateCustom: (exercise: ExerciseDef, scope: 'session' | 'phase') => void;
  onClose: () => void;
}

export const SwapExerciseSheet: React.FC<SwapSheetProps> = ({
  open,
  movementClass,
  currentExerciseId,
  customExercises,
  location,
  onSelect,
  onCreateCustom,
  onClose,
}) => {
  const [scope, setScope] = useState<'session' | 'phase'>('phase');
  const [showCustom, setShowCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customLoadType, setCustomLoadType] = useState<LoadType>(
    location === 'home' ? 'db_per_hand' : 'stack'
  );
  const titleId = useId();

  useModalSheet(open, onClose);

  if (!open) return null;

  const ladder = getThreatLadder(movementClass, customExercises, location);

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    const newEx: ExerciseDef = {
      id: `custom_${Date.now()}`,
      name: trimmed,
      movementClass,
      threatRank: ladder.length + 1,
      loadType: customLoadType,
      homeCompatible: location === 'home' ? true : undefined,
      setupCues: [
        'Set seat/pads for a supported, low-back-neutral position.',
        'Move smoothly through a pain-tolerable range of motion.',
      ],
      youtubeQuery: `${trimmed} proper form`,
    };
    onCreateCustom(newEx, scope);
    setCustomName('');
    setShowCustom(false);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl bg-[#171a21] border-t border-[#2a303d] safe-bottom overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#2a303d]">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs uppercase tracking-wider text-rose-400 font-semibold">
                {MOVEMENT_CLASS_LABELS[movementClass]}
              </p>
              {location === 'home' && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                  Home Equipment
                </span>
              )}
            </div>
            <h3 id={titleId} className="text-lg font-bold text-white">
              Swap Exercise
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-[#20242e] text-gray-300 active:scale-95"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0">
          <div className="px-5 py-3 bg-[#12151b] border-b border-[#2a303d]">
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#20242e]">
              <button
                type="button"
                onClick={() => setScope('session')}
                className={`py-2 text-xs font-semibold rounded-lg transition ${
                  scope === 'session'
                    ? 'bg-[#e11d48] text-white shadow'
                    : 'text-gray-400'
                }`}
              >
                This Session Only
              </button>
              <button
                type="button"
                onClick={() => setScope('phase')}
                className={`py-2 text-xs font-semibold rounded-lg transition ${
                  scope === 'phase'
                    ? 'bg-[#e11d48] text-white shadow'
                    : 'text-gray-400'
                }`}
              >
                Rest of Phase
              </button>
            </div>
            <p className="text-[11px] text-gray-400 mt-2">
              Ordered <span className="text-emerald-400 font-medium">least</span> →{' '}
              <span className="text-amber-400 font-medium">greatest</span> perceived back threat (per BBM guide). Pick the highest-threat option that stays pain-tolerable.
            </p>
          </div>

          <div className="px-5 py-3 space-y-2">
            {ladder.map((ex, idx) => {
              const active = ex.id === currentExerciseId;
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => {
                    onSelect(ex, scope);
                    onClose();
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border flex items-center justify-between gap-3 active:scale-[0.99] transition ${
                    active
                      ? 'bg-rose-500/15 border-rose-500/60'
                      : 'bg-[#20242e] border-[#2a303d] hover:border-gray-600'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/40 text-gray-400 tnum">
                        #{idx + 1}
                      </span>
                      <span className="font-semibold text-sm text-white truncate">
                        {ex.name}
                      </span>
                    </div>
                    <p className="text-xs text-gray-400 mt-1">
                      {LOAD_TYPE_LABELS[ex.loadType].short}
                    </p>
                  </div>
                  {active && (
                    <span className="shrink-0 w-7 h-7 rounded-full bg-rose-500 text-white flex items-center justify-center">
                      <Check className="w-4 h-4" />
                    </span>
                  )}
                </button>
              );
            })}

            {!showCustom ? (
              <button
                type="button"
                onClick={() => setShowCustom(true)}
                className="w-full py-3 rounded-2xl border border-dashed border-[#3a4254] text-sm font-semibold text-gray-300 flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Plus className="w-4 h-4" />
                Add Custom Machine / Exercise
              </button>
            ) : (
              <form
                onSubmit={handleAddCustom}
                className="p-4 rounded-2xl bg-[#20242e] border border-[#3a4254] space-y-3"
              >
                <p className="text-xs font-semibold text-gray-200">Custom Exercise</p>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder={
                    location === 'home'
                      ? 'e.g. DB Floor Press'
                      : 'e.g. Converging Chest Press'
                  }
                  aria-label="Custom exercise name"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0f1115] border border-[#2a303d] text-base text-white placeholder:text-gray-500 focus:outline-none focus:border-rose-500"
                  autoFocus
                />
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    {CUSTOM_LOAD_TYPES.map((lt) => (
                      <button
                        key={lt}
                        type="button"
                        onClick={() => setCustomLoadType(lt)}
                        className={`py-2 px-2 rounded-xl text-xs font-medium border ${
                          customLoadType === lt
                            ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                            : 'bg-[#0f1115] border-[#2a303d] text-gray-400'
                        }`}
                      >
                        {LOAD_TYPE_LABELS[lt].short}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-gray-400 px-0.5">
                    {LOAD_TYPE_LABELS[customLoadType].hint}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCustom(false)}
                    className="flex-1 py-2.5 rounded-xl bg-[#171a21] text-xs font-semibold text-gray-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-[#e11d48] text-xs font-semibold text-white"
                  >
                    Save &amp; Use
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export interface WorkoutOptionsSheetProps {
  open: boolean;
  exerciseName: string | null;
  painFlag: boolean;
  canUndoPrevious: boolean;
  previousStepLabel?: string | null;
  canSkipExercise: boolean;
  canSwitchLocation: boolean;
  currentLocation: WorkoutLocation;
  onShowCues: () => void;
  onOpenSwap: () => void;
  onTogglePainFlag: () => void;
  onPreviousStep: () => void;
  onSkipExercise: () => void;
  onSwitchLocation?: () => void;
  onFinishEarly: () => void;
  onClose: () => void;
}

export const WorkoutOptionsSheet: React.FC<WorkoutOptionsSheetProps> = ({
  open,
  exerciseName,
  painFlag,
  canUndoPrevious,
  previousStepLabel,
  canSkipExercise,
  canSwitchLocation,
  currentLocation,
  onShowCues,
  onOpenSwap,
  onTogglePainFlag,
  onPreviousStep,
  onSkipExercise,
  onSwitchLocation,
  onFinishEarly,
  onClose,
}) => {
  const titleId = useId();
  useModalSheet(open, onClose);

  if (!open) return null;

  const targetLocLabel = currentLocation === 'home' ? 'Gym' : 'Home';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl bg-[#171a21] border-t border-[#2a303d] safe-bottom overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#2a303d]">
          <div className="min-w-0 pr-3">
            <p className="text-[11px] uppercase tracking-wider text-gray-400 font-semibold">
              Workout Options
            </p>
            <h3 id={titleId} className="text-base font-bold text-white truncate">
              {exerciseName ?? 'Current Session'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-[#20242e] text-gray-300 active:scale-95 shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0 px-4 py-3 space-y-2">
          {exerciseName && (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onShowCues();
                }}
                className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#20242e] border border-[#2a303d] text-left active:scale-[0.99] transition"
              >
                <span className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-300 flex items-center justify-center shrink-0">
                  <Info className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">
                    How to Do This (Setup Cues)
                  </p>
                  <p className="text-xs text-gray-400">
                    Offline low-back-safe cues &amp; demo search
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSwap();
                }}
                className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#20242e] border border-[#2a303d] text-left active:scale-[0.99] transition"
              >
                <span className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-300 flex items-center justify-center shrink-0">
                  <ArrowLeftRight className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Swap Exercise</p>
                  <p className="text-xs text-gray-400">
                    {currentLocation === 'home'
                      ? 'Pick another home-friendly option'
                      : 'Step up or down the back-threat ladder'}
                  </p>
                </div>
              </button>

              <div
                className={`rounded-2xl border transition overflow-hidden ${
                  painFlag
                    ? 'bg-amber-500/12 border-amber-500/45'
                    : 'bg-[#20242e] border-[#2a303d]'
                }`}
              >
                <button
                  type="button"
                  onClick={onTogglePainFlag}
                  aria-pressed={painFlag}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left active:scale-[0.99] transition"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        painFlag
                          ? 'bg-amber-500 text-black'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      <AlertCircle className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">
                        Back Feels Irritated
                      </p>
                      <p className="text-xs text-gray-400">
                        {painFlag
                          ? 'Flagged for this movement — tap to clear'
                          : 'Flag irritation & step down if needed'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                      painFlag
                        ? 'bg-amber-500 text-black'
                        : 'bg-[#171a21] text-gray-400 border border-[#2f3646]'
                    }`}
                  >
                    {painFlag ? 'ON' : 'OFF'}
                  </span>
                </button>
                {painFlag && (
                  <div className="px-4 pb-3.5 pt-1 flex items-center justify-between gap-3 border-t border-amber-500/20">
                    <p className="text-xs text-amber-200 leading-snug">
                      Try stepping down 1 notch or reducing weight.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSwap();
                      }}
                      className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-500 text-black text-xs font-bold active:scale-95"
                    >
                      Swap Now
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <button
            type="button"
            disabled={!canUndoPrevious}
            onClick={() => {
              onClose();
              onPreviousStep();
            }}
            className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl border text-left transition ${
              canUndoPrevious
                ? 'bg-[#20242e] border-[#2a303d] active:scale-[0.99]'
                : 'bg-[#171a21] border-[#222733] opacity-50 cursor-not-allowed'
            }`}
          >
            <span className="w-9 h-9 rounded-xl bg-[#171a21] border border-[#2f3646] text-gray-300 flex items-center justify-center shrink-0">
              <Undo2 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Previous Step</p>
              <p className="text-xs text-gray-400 truncate">
                {canUndoPrevious
                  ? previousStepLabel
                    ? `Redo ${previousStepLabel}`
                    : 'Undo & redo last completed step'
                  : 'No completed step to undo yet'}
              </p>
            </div>
          </button>

          {canSkipExercise && exerciseName && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSkipExercise();
              }}
              className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#20242e] border border-[#2a303d] text-left active:scale-[0.99] transition"
            >
              <span className="w-9 h-9 rounded-xl bg-[#171a21] border border-[#2f3646] text-gray-300 flex items-center justify-center shrink-0">
                <SkipForward className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">Skip This Exercise</p>
                <p className="text-xs text-gray-400">
                  Skip remaining sets of {exerciseName}
                </p>
              </div>
            </button>
          )}

          {canSwitchLocation && onSwitchLocation && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchLocation();
              }}
              className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#20242e] border border-emerald-500/35 text-left active:scale-[0.99] transition"
            >
              <span className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
                {currentLocation === 'home' ? (
                  <Building2 className="w-4 h-4" />
                ) : (
                  <Home className="w-4 h-4" />
                )}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">
                  Switch to {targetLocLabel}
                </p>
                <p className="text-xs text-gray-400">
                  Reload today&apos;s workout for {targetLocLabel.toLowerCase()} equipment
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onFinishEarly();
            }}
            className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-left active:scale-[0.99] transition"
          >
            <span className="w-9 h-9 rounded-xl bg-rose-500/20 text-rose-300 flex items-center justify-center shrink-0">
              <Flag className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-rose-200">
                Finish Workout Early
              </p>
              <p className="text-xs text-rose-200/70">
                Go to 5-second pain &amp; effort check-in
              </p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};

export interface CuesSheetProps {
  exercise: ExerciseDef | null;
  onClose: () => void;
}

export const FormCuesSheet: React.FC<CuesSheetProps> = ({ exercise, onClose }) => {
  const titleId = useId();
  useModalSheet(Boolean(exercise), onClose);

  if (!exercise) return null;

  const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    exercise.youtubeQuery
  )}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl bg-[#171a21] border-t border-[#2a303d] safe-bottom">
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span
                className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md mb-1 ${
                  exercise.loadType === 'assisted'
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {LOAD_TYPE_LABELS[exercise.loadType].short}
              </span>
              <h3 id={titleId} className="text-lg font-bold text-white">
                {exercise.name}
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">
                {LOAD_TYPE_LABELS[exercise.loadType].hint}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-[#20242e] text-gray-300 active:scale-95"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="rounded-2xl bg-[#20242e] border border-[#2a303d] p-4 space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Setup &amp; Low-Back Safe Cues (Offline)
            </p>
            <ul className="space-y-2">
              {exercise.setupCues.map((cue, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-sm text-gray-200 leading-snug"
                >
                  <span className="w-5 h-5 rounded-full bg-rose-500/20 text-rose-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <span>{cue}</span>
                </li>
              ))}
            </ul>
          </div>

          <a
            href={ytUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 rounded-2xl bg-[#20242e] border border-[#323a4b] text-sm font-semibold text-gray-200 flex items-center justify-center gap-2 active:scale-[0.99]"
          >
            <ExternalLink className="w-4 h-4 text-rose-400" />
            Search Form Demo on YouTube
          </a>
        </div>
      </div>
    </div>
  );
};

export interface RpeGuideSheetProps {
  open: boolean;
  onClose: () => void;
}

export const RpeGuideSheet: React.FC<RpeGuideSheetProps> = ({ open, onClose }) => {
  const titleId = useId();
  useModalSheet(open, onClose);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl bg-[#171a21] border-t border-[#2a303d] safe-bottom overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#2a303d]">
          <div>
            <p className="text-xs uppercase tracking-wider text-rose-400 font-semibold">
              Barbell Medicine Scale
            </p>
            <h3 id={titleId} className="text-lg font-bold text-white">
              RPE Quick Guide
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-[#20242e] text-gray-300 active:scale-95"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0 px-5 py-3 space-y-2">
          <p className="text-xs text-gray-400 pb-1">
            Consistency matters more than perfection. Rate how many clean reps you had left in the tank at the end of the set:
          </p>
          {BBM_RPE_GUIDE.map((row) => (
            <div
              key={row.rpe}
              className="flex items-center gap-3 p-3 rounded-2xl bg-[#20242e] border border-[#2a303d]"
            >
              <span className="w-12 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 font-bold text-sm text-center tnum shrink-0">
                @{row.rpe}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white">{row.rir}</p>
                <p className="text-xs text-gray-400 leading-snug">{row.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export interface FinishSessionSheetProps {
  open: boolean;
  defaultDurationMin: number;
  week: number;
  day: number;
  setsCompleted: number;
  showPhase1Gate: boolean;
  location?: WorkoutLocation;
  onSave: (payload: {
    durationMin: number;
    sessionRpe: number;
    postPain: number;
    functionOk: boolean;
    notes: string;
    phase1Decision?: 'repeat' | 'advance_phase2';
  }) => void;
  onClose: () => void;
}

export const FinishSessionSheet: React.FC<FinishSessionSheetProps> = ({
  open,
  defaultDurationMin,
  week,
  day,
  setsCompleted,
  showPhase1Gate,
  location,
  onSave,
  onClose,
}) => {
  const [durationMin, setDurationMin] = useState(() => Math.max(1, defaultDurationMin));
  const [sessionRpe, setSessionRpe] = useState(7);
  const [postPain, setPostPain] = useState(0);
  const [functionOk, setFunctionOk] = useState(true);
  const [notes, setNotes] = useState('');
  const [phase1Decision, setPhase1Decision] = useState<'repeat' | 'advance_phase2'>(
    'advance_phase2'
  );
  const [confirmEmptySave, setConfirmEmptySave] = useState(false);
  const titleId = useId();

  useModalSheet(open, onClose);

  if (!open) return null;

  const sessionAu = durationMin * sessionRpe;

  const submitSave = () => {
    onSave({
      durationMin,
      sessionRpe,
      postPain,
      functionOk,
      notes: notes.trim(),
      phase1Decision: showPhase1Gate ? phase1Decision : undefined,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl bg-[#171a21] border-t border-[#2a303d] safe-bottom overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#2a303d]">
          <div>
            <p
              className={`text-xs font-semibold ${
                setsCompleted === 0 ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              Week {week} · Day {day}
              {location ? ` · ${location === 'home' ? 'Home' : 'Gym'}` : ''} ·{' '}
              {setsCompleted} {setsCompleted === 1 ? 'set' : 'sets'} logged
            </p>
            <h3 id={titleId} className="text-lg font-bold text-white">
              Finish &amp; Check-In
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-[#20242e] text-gray-300 active:scale-95"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0 px-5 py-4 space-y-5">
          {setsCompleted === 0 && (
            <div className="p-3 rounded-2xl bg-amber-500/12 border border-amber-500/35 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-200 leading-snug">
                No sets are logged yet. Go back to check off your sets, or confirm below if you intentionally want to save a 0-set session.
              </p>
            </div>
          )}

          {/* Duration & Session AU */}
          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#20242e] border border-[#2a303d]">
            <div>
              <p className="text-xs font-semibold text-gray-400">Session Time</p>
              <p className="text-xl font-bold text-white tnum">{durationMin} min</p>
              <p className="text-[11px] text-gray-400 tnum">
                Session Load: <span className="text-rose-300 font-semibold">{sessionAu}</span>
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {[-5, -1, 1, 5].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => setDurationMin((m) => Math.max(1, m + delta))}
                  className="px-2.5 py-2 rounded-xl bg-[#171a21] border border-[#2a303d] text-xs font-bold text-gray-200 tnum active:scale-95"
                >
                  {delta > 0 ? `+${delta}` : delta}
                </button>
              ))}
            </div>
          </div>

          {/* Session RPE */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold uppercase tracking-wider text-gray-300">
                Overall Difficulty (1–10)
              </p>
              <span className="text-xs font-bold text-rose-400 tnum">
                Difficulty {sessionRpe}/10
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setSessionRpe(v)}
                  className={`py-2.5 rounded-xl text-sm font-bold tnum transition ${
                    sessionRpe === v
                      ? 'bg-[#e11d48] text-white shadow'
                      : 'bg-[#20242e] text-gray-300 border border-[#2a303d]'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-[10px] text-gray-400 mt-1.5 px-1">
              <span>5: Easy</span>
              <span>6–8: Target zone</span>
              <span>10: Exhausted</span>
            </div>
          </div>

          {/* Back Pain (0-10) — 6-column grid for comfortable thumb targets */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold uppercase tracking-wider text-gray-300">
                Low Back Pain Right Now (0–10)
              </p>
              <span
                className={`text-xs font-bold tnum ${
                  postPain <= 3
                    ? 'text-emerald-400'
                    : postPain <= 6
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}
              >
                {postPain} / 10
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setPostPain(v)}
                  className={`py-2.5 rounded-xl text-sm font-bold tnum transition ${
                    postPain === v
                      ? v <= 3
                        ? 'bg-emerald-500 text-black'
                        : v <= 6
                        ? 'bg-amber-500 text-black'
                        : 'bg-rose-500 text-white'
                      : 'bg-[#20242e] text-gray-300 border border-[#2a303d]'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          {/* BBM Rule 1: Function Check */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-gray-300 mb-2">
              Moving Normally? (BBM Rule #1)
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFunctionOk(true)}
                className={`py-3 px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition ${
                  functionOk
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                    : 'bg-[#20242e] border-[#2a303d] text-gray-400'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                Yes · Moving Fine
              </button>
              <button
                type="button"
                onClick={() => setFunctionOk(false)}
                className={`py-3 px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition ${
                  !functionOk
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-[#20242e] border-[#2a303d] text-gray-400'
                }`}
              >
                <AlertTriangle className="w-4 h-4" />
                Limited / Flared
              </button>
            </div>
            {!functionOk && (
              <p className="text-[11px] text-amber-300 mt-2 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 leading-snug">
                BBM Guidance: {BBM_TWO_RULES[0]} Next session, step down 1 notch on the exercise threat ladder or trim load.
              </p>
            )}
          </div>

          {/* Phase 1 Gate (End of Week 1 or Week 2) */}
          {showPhase1Gate && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2.5">
              <p className="text-xs font-bold text-rose-300 uppercase tracking-wider">
                Phase 1 Checkpoint (Week {week} Complete)
              </p>
              <p className="text-xs text-gray-300 leading-snug">
                Per BBM, Phase 1 can last 1–3 weeks depending on how your symptoms are trending. Ready to move into Phase 2?
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPhase1Decision('advance_phase2')}
                  className={`py-2.5 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                    phase1Decision === 'advance_phase2'
                      ? 'bg-[#e11d48] border-[#e11d48] text-white'
                      : 'bg-[#171a21] border-[#2a303d] text-gray-300'
                  }`}
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  Advance to Phase 2
                </button>
                <button
                  type="button"
                  onClick={() => setPhase1Decision('repeat')}
                  className={`py-2.5 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                    phase1Decision === 'repeat'
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-[#171a21] border-[#2a303d] text-gray-300'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Repeat Phase 1 (Wk {week + 1})
                </button>
              </div>
            </div>
          )}

          {/* Optional Note */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">
              Quick Note (Optional)
            </p>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Machine seat pin #, how back felt, etc."
              aria-label="Workout note"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0f1115] border border-[#2a303d] text-base text-white placeholder:text-gray-500 focus:outline-none focus:border-rose-500"
            />
          </div>
        </div>

        <div className="shrink-0 px-5 pt-3 pb-4 border-t border-[#2a303d]">
          {setsCompleted === 0 && confirmEmptySave ? (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-amber-200 text-center">
                Save workout with 0 logged sets? This will record a session and advance your cursor.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmEmptySave(false)}
                  className="py-3.5 rounded-2xl bg-[#20242e] border border-[#2a303d] text-gray-200 font-bold text-sm active:scale-[0.99]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submitSave}
                  className="py-3.5 rounded-2xl bg-amber-500 text-black font-bold text-sm active:scale-[0.99]"
                >
                  Save Empty Workout
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (setsCompleted === 0) {
                  setConfirmEmptySave(true);
                  return;
                }
                submitSave();
              }}
              className="w-full py-4 rounded-2xl bg-[#e11d48] hover:bg-[#f43f5e] text-white font-bold text-base shadow-lg shadow-rose-950/50 active:scale-[0.99] transition"
            >
              Save Workout
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
