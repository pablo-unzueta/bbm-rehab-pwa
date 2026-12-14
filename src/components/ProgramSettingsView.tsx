import React, { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  BookOpen,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  Dumbbell,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
  Home,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Upload,
  UploadCloud,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppSettings, AppState, PhaseNumber, WorkoutLocation } from '../types';
import {
  BBM_ASSESSMENT_LINKS,
  BBM_RED_FLAGS,
  BBM_TWO_RULES,
  getDaysInWeek,
  PHASE_META,
} from '../data/program';
import { CODE_GS_SCRIPT } from '../utils/sheetsSync';
import {
  buildWorkoutCsv,
  parseImportedBackup,
  shareOrDownloadFile,
} from '../utils/storage';
import { RpeGuideSheet } from './WorkoutSheets';

export interface ProgramSettingsViewProps {
  state: AppState;
  isOnline: boolean;
  syncing: boolean;
  lastSyncMessage: string | null;
  unsyncedCount?: number;
  onStartSpecificDay: (week: number, day: number) => void;
  onSetCursor: (week: number, day: number) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onManualSync: () => Promise<void>;
  onTestWebhook: (overrideUrl?: string, overrideToken?: string) => Promise<string>;
  onBackfillUnsynced?: () => void;
  onImportState: (next: AppState) => void;
  onResetAllData: () => void;
}

export const ProgramSettingsView: React.FC<ProgramSettingsViewProps> = ({
  state,
  isOnline,
  syncing,
  lastSyncMessage,
  unsyncedCount = 0,
  onStartSpecificDay,
  onSetCursor,
  onUpdateSettings,
  onManualSync,
  onTestWebhook,
  onBackfillUnsynced,
  onImportState,
  onResetAllData,
}) => {
  const [subTab, setSubTab] = useState<'program' | 'settings'>('program');
  const [selectedWeek, setSelectedWeek] = useState<number>(state.cursor.week);
  const [confirmStartDay, setConfirmStartDay] = useState<{
    week: number;
    day: number;
  } | null>(null);
  const [webhookUrlDraft, setWebhookUrlDraft] = useState<string>(
    state.settings.sheetsWebhookUrl
  );
  const [secretTokenDraft, setSecretTokenDraft] = useState<string>(
    state.settings.sheetsSecretToken
  );
  const [showSecretToken, setShowSecretToken] = useState(false);
  const [showCodeGs, setShowCodeGs] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [showRpeGuide, setShowRpeGuide] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const location: WorkoutLocation = state.location === 'home' ? 'home' : 'gym';

  // Sync week browser when cursor week changes (e.g. backup restore or full reset)
  useEffect(() => {
    setSelectedWeek(state.cursor.week);
  }, [state.cursor.week]);

  // Sync buffered credentials when settings change externally (hydration/restore/reset)
  useEffect(() => {
    setWebhookUrlDraft(state.settings.sheetsWebhookUrl);
  }, [state.settings.sheetsWebhookUrl]);

  useEffect(() => {
    setSecretTokenDraft(state.settings.sheetsSecretToken);
  }, [state.settings.sheetsSecretToken]);

  useEffect(() => {
    if (!state.activeDraft) {
      setConfirmStartDay(null);
    }
  }, [state.activeDraft]);

  // Clean up any pending toast/copy timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const completedKeySet = new Set(state.sessions.map((s) => `${s.week}-${s.day}`));

  const daysInSelectedWeek = getDaysInWeek(selectedWeek, location);
  const selectedPhase: PhaseNumber =
    selectedWeek <= 3 ? 1 : selectedWeek <= 8 ? 2 : 3;

  const activeDraftLoggedSets = state.activeDraft
    ? state.activeDraft.exercises.reduce(
        (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
        0
      )
    : 0;

  const hasUnsavedSyncConfig =
    webhookUrlDraft.trim() !== state.settings.sheetsWebhookUrl.trim() ||
    secretTokenDraft.trim() !== state.settings.sheetsSecretToken.trim();

  const notify = (msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setStatusToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setStatusToast(null);
      toastTimerRef.current = null;
    }, 3500);
  };

  const commitSyncSettings = (): { nextUrl: string; nextToken: string } => {
    const nextUrl = webhookUrlDraft.trim();
    const nextToken = secretTokenDraft.trim();
    if (
      nextUrl !== state.settings.sheetsWebhookUrl ||
      nextToken !== state.settings.sheetsSecretToken
    ) {
      onUpdateSettings({
        sheetsWebhookUrl: nextUrl,
        sheetsSecretToken: nextToken,
      });
    }
    return { nextUrl, nextToken };
  };

  const handleCopyCodeGs = async () => {
    try {
      await navigator.clipboard.writeText(CODE_GS_SCRIPT);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopiedCode(true);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedCode(false);
        copyTimerRef.current = null;
      }, 2500);
    } catch {
      notify('Copy failed — select from the box below.');
    }
  };

  const handleExportJson = async () => {
    const dateTag = new Date().toISOString().slice(0, 10);
    // Strip credentials and pending sync queue from portable JSON backups
    const sanitizedExport: AppState = {
      ...state,
      syncQueue: [],
      settings: {
        ...state.settings,
        sheetsWebhookUrl: '',
        sheetsSecretToken: '',
      },
    };
    const mode = await shareOrDownloadFile(
      `bbm-rehab-backup-${dateTag}.json`,
      JSON.stringify(sanitizedExport, null, 2),
      'application/json'
    );
    notify(mode === 'shared' ? 'Opened Share Sheet for backup' : 'JSON backup downloaded');
  };

  const handleExportCsv = async () => {
    const dateTag = new Date().toISOString().slice(0, 10);
    const csv = buildWorkoutCsv(state);
    const mode = await shareOrDownloadFile(
      `bbm-rehab-workouts-${dateTag}.csv`,
      csv,
      'text/csv'
    );
    notify(mode === 'shared' ? 'Opened Share Sheet for CSV' : 'CSV exported');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseImportedBackup(
          String(reader.result || ''),
          state.settings
        );
        onImportState(imported);
        notify(`Restored ${imported.sessions.length} workouts!`);
      } catch (err) {
        notify((err as Error).message || 'Could not import file');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunTest = async () => {
    const { nextUrl, nextToken } = commitSyncSettings();
    if (!nextUrl) return;
    setTesting(true);
    setTestResult(null);
    try {
      const msg = await onTestWebhook(nextUrl, nextToken);
      setTestResult(msg);
    } finally {
      setTesting(false);
    }
  };

  const handleManualSyncClick = () => {
    commitSyncSettings();
    setTestResult(null);
    void onManualSync();
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-3 pb-28 space-y-4">
      {/* Header + Segmented Switch */}
      <div className="space-y-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-rose-400">
            Program &amp; Settings
          </p>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">More</h1>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#171a21] border border-[#2a303d]">
          <button
            type="button"
            onClick={() => setSubTab('program')}
            className={`py-2.5 rounded-xl text-xs font-bold transition ${
              subTab === 'program'
                ? 'bg-[#e11d48] text-white shadow'
                : 'text-gray-400'
            }`}
          >
            Program &amp; Guide
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`py-2.5 rounded-xl text-xs font-bold transition ${
              subTab === 'settings'
                ? 'bg-[#e11d48] text-white shadow'
                : 'text-gray-400'
            }`}
          >
            Sync &amp; Backup
          </button>
        </div>
      </div>

      {statusToast && (
        <div className="px-4 py-2.5 rounded-2xl bg-emerald-500/20 border border-emerald-500/50 text-xs font-semibold text-emerald-200">
          {statusToast}
        </div>
      )}

      {subTab === 'program' ? (
        <div className="space-y-4">
          {/* Phase & Week Selector */}
          <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs font-bold uppercase tracking-wider text-rose-400">
                {PHASE_META[selectedPhase].name}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#11141b] border border-[#2a303d] text-[11px] font-semibold text-gray-300">
                  {location === 'home' ? (
                    <>
                      <Home className="w-3 h-3 text-sky-400" />
                      Showing Home plan
                    </>
                  ) : (
                    <>
                      <Dumbbell className="w-3 h-3 text-rose-400" />
                      Showing Gym plan
                    </>
                  )}
                </span>
                <span className="text-[11px] text-gray-400">
                  {PHASE_META[selectedPhase].daysPerWeek}d/wk
                </span>
              </div>
            </div>
            <p className="text-xs text-gray-400 leading-snug">
              {PHASE_META[selectedPhase].goal}
            </p>

            {/* Week pills 1..12 */}
            <div className="grid grid-cols-6 gap-1.5 pt-1">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((wk) => {
                const isCursorWeek = state.cursor.week === wk;
                const wkDays = getDaysInWeek(wk, location);
                const wkDone = wkDays.every((d) =>
                  completedKeySet.has(`${wk}-${d.day}`)
                );
                return (
                  <button
                    key={wk}
                    type="button"
                    onClick={() => {
                      setConfirmStartDay(null);
                      setSelectedWeek(wk);
                    }}
                    className={`py-2 rounded-xl text-xs font-bold tnum border relative transition ${
                      selectedWeek === wk
                        ? 'bg-[#e11d48] border-[#e11d48] text-white'
                        : wkDone
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-[#20242e] border-[#2a303d] text-gray-300'
                    }`}
                  >
                    W{wk}
                    {isCursorWeek && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-rose-400" />
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] text-gray-500 px-0.5">
              <span>W1–3: Phase 1</span>
              <span>W4–8: Phase 2</span>
              <span>W9–12: Phase 3</span>
            </div>
          </section>

          {/* Days in Selected Week */}
          <section className="space-y-2.5">
            {daysInSelectedWeek.map((d) => {
              const isDone = completedKeySet.has(`${d.week}-${d.day}`);
              const isNext =
                state.cursor.week === d.week && state.cursor.day === d.day;
              const isConfirmingOverwrite =
                confirmStartDay?.week === d.week &&
                confirmStartDay?.day === d.day &&
                state.activeDraft !== null;

              return (
                <div
                  key={`${d.week}-${d.day}`}
                  className={`p-4 rounded-3xl bg-[#171a21] border space-y-3 ${
                    isNext ? 'border-rose-500/60' : 'border-[#2a303d]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-rose-400">
                          Week {d.week} · Day {d.day}
                        </span>
                        {isNext && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">
                            Next Up
                          </span>
                        )}
                        {isDone && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 inline-flex items-center gap-0.5">
                            <CheckCircle2 className="w-3 h-3" /> Done
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-white mt-0.5">{d.title}</h3>
                      <p className="text-xs text-gray-400 mt-0.5">
                        ~{d.estimatedMinutes} min · Rest {Math.floor(d.defaultRestSec / 60)}:
                        {(d.defaultRestSec % 60).toString().padStart(2, '0')}
                      </p>
                    </div>
                  </div>

                  {isConfirmingOverwrite && state.activeDraft ? (
                    <div className="p-3 rounded-2xl bg-[#11141a] border border-amber-500/40 space-y-2">
                      <p className="text-xs text-amber-200 leading-snug">
                        Replace active{' '}
                        {state.activeDraft.location === 'home' ? 'Home' : 'Gym'} workout{' '}
                        <span className="font-bold text-white">
                          Wk {state.activeDraft.week} · Day {state.activeDraft.day}
                        </span>{' '}
                        ({activeDraftLoggedSets}{' '}
                        {activeDraftLoggedSets === 1 ? 'set' : 'sets'} logged)?
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmStartDay(null)}
                          className="py-2 rounded-xl bg-[#20242e] text-xs font-bold text-gray-300 active:scale-95"
                        >
                          Keep Active
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmStartDay(null);
                            onStartSpecificDay(d.week, d.day);
                          }}
                          className="py-2 rounded-xl bg-rose-600 text-xs font-bold text-white active:scale-95"
                        >
                          Replace &amp; Start
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (state.activeDraft) {
                            setConfirmStartDay({ week: d.week, day: d.day });
                          } else {
                            onStartSpecificDay(d.week, d.day);
                          }
                        }}
                        className="flex-1 py-2.5 rounded-xl bg-[#e11d48] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 active:scale-95"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Start Now
                      </button>
                      {!isNext && (
                        <button
                          type="button"
                          onClick={() => {
                            onSetCursor(d.week, d.day);
                            notify(`Next Workout set to Week ${d.week} · Day ${d.day}`);
                          }}
                          className="px-3.5 py-2.5 rounded-xl bg-[#20242e] border border-[#2f3646] text-xs font-semibold text-gray-200 active:scale-95"
                        >
                          Set as Next
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          {/* BBM Rehab Rules & Safety Card */}
          <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-rose-400" />
                <h2 className="text-sm font-bold text-white">BBM Rehab Rules &amp; Tools</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowRpeGuide(true)}
                className="text-xs font-bold text-rose-400 inline-flex items-center gap-1"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                RPE Guide
              </button>
            </div>

            <div className="space-y-2 text-xs text-gray-300">
              {BBM_TWO_RULES.map((rule, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 p-2.5 rounded-xl bg-[#20242e]"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{rule}</span>
                </div>
              ))}
            </div>

            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-[11px] text-rose-200 leading-snug">
              <AlertOctagon className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{BBM_RED_FLAGS}</span>
            </div>

            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Optional Periodic Assessments (Baseline · Wk 5 · End)
              </p>
              {BBM_ASSESSMENT_LINKS.map((item) => (
                <a
                  key={item.name}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#20242e] text-xs font-semibold text-gray-200"
                >
                  <span>{item.name}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-gray-400" />
                </a>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Google Sheets Sync Card */}
          <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">Google Sheets Sync</h2>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#20242e] text-gray-300">
                {state.syncQueue.length} queued
              </span>
            </div>

            <p className="text-xs text-gray-400 leading-snug">
              Logs save instantly on your iPhone first. When online, completed workouts, 24h checks, and GPP automatically append to{' '}
              <code className="text-gray-200">Workout Log</code>,{' '}
              <code className="text-gray-200">Sessions</code>, and{' '}
              <code className="text-gray-200">GPP Log</code>.
            </p>

            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="sheets-webhook-url"
                  className="block text-[11px] font-semibold text-gray-400 mb-1"
                >
                  Apps Script Web App URL
                </label>
                <input
                  id="sheets-webhook-url"
                  type="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={webhookUrlDraft}
                  onChange={(e) => setWebhookUrlDraft(e.target.value)}
                  onBlur={commitSyncSettings}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0f1115] border border-[#2a303d] text-base text-white placeholder:text-gray-600 focus:outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label
                  htmlFor="sheets-secret-token"
                  className="block text-[11px] font-semibold text-gray-400 mb-1"
                >
                  Optional Secret Token (must match Code.gs if set)
                </label>
                <div className="relative">
                  <input
                    id="sheets-secret-token"
                    type={showSecretToken ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={secretTokenDraft}
                    onChange={(e) => setSecretTokenDraft(e.target.value)}
                    onBlur={commitSyncSettings}
                    placeholder="Leave blank if unused"
                    className="w-full pl-3 pr-11 py-2.5 rounded-xl bg-[#0f1115] border border-[#2a303d] text-base text-white placeholder:text-gray-600 focus:outline-none focus:border-rose-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecretToken((v) => !v)}
                    aria-label={
                      showSecretToken ? 'Hide secret token' : 'Show secret token'
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-gray-400 hover:text-white"
                  >
                    {showSecretToken ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {hasUnsavedSyncConfig && (
                <button
                  type="button"
                  onClick={() => {
                    commitSyncSettings();
                    notify('Sheets sync settings saved.');
                  }}
                  className="w-full py-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/50 text-emerald-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Sync Settings
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!webhookUrlDraft.trim() || testing || !isOnline}
                  onClick={handleRunTest}
                  className="py-2.5 rounded-xl bg-[#20242e] border border-[#2f3646] text-xs font-bold text-gray-200 disabled:opacity-40 active:scale-95"
                >
                  {testing ? 'Testing...' : 'Test Connection'}
                </button>
                <button
                  type="button"
                  disabled={
                    !webhookUrlDraft.trim() ||
                    syncing ||
                    state.syncQueue.length === 0 ||
                    !isOnline
                  }
                  onClick={handleManualSyncClick}
                  className="py-2.5 rounded-xl bg-[#e11d48] text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-40 active:scale-95"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  Sync Now ({state.syncQueue.length})
                </button>
              </div>

              {unsyncedCount > 0 &&
                onBackfillUnsynced &&
                state.settings.sheetsWebhookUrl.trim() && (
                  <button
                    type="button"
                    disabled={syncing || !isOnline}
                    onClick={() => {
                      commitSyncSettings();
                      setTestResult(null);
                      onBackfillUnsynced();
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#20242e] border border-emerald-500/40 text-xs font-bold text-emerald-300 inline-flex items-center justify-center gap-1.5 disabled:opacity-40 active:scale-95"
                  >
                    <UploadCloud className="w-4 h-4" />
                    Sync Unsynced History ({unsyncedCount})
                  </button>
                )}

              {(testResult || lastSyncMessage) && (
                <p className="text-xs text-gray-300 bg-[#11141a] border border-[#242a38] rounded-xl px-3 py-2">
                  {testResult || lastSyncMessage}
                </p>
              )}
            </div>

            {/* Copy-paste Apps Script Drawer */}
            <div className="pt-1 border-t border-[#242a38] space-y-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowCodeGs((v) => !v)}
                  className="text-xs font-bold text-rose-400"
                >
                  {showCodeGs ? 'Hide Code.gs Setup Script' : 'View 2-Min Code.gs Setup Script'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyCodeGs}
                  className="px-2.5 py-1.5 rounded-lg bg-[#20242e] text-[11px] font-bold text-gray-200 inline-flex items-center gap-1 active:scale-95"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy Code.gs
                    </>
                  )}
                </button>
              </div>

              {showCodeGs && (
                <pre className="p-3 rounded-xl bg-[#0a0c10] border border-[#242a38] text-[10px] text-gray-300 overflow-x-auto max-h-56 leading-relaxed">
                  {CODE_GS_SCRIPT}
                </pre>
              )}
            </div>
          </section>

          {/* Audio Preferences */}
          <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {state.settings.soundEnabled ? (
                <Volume2 className="w-5 h-5 text-emerald-400 shrink-0" />
              ) : (
                <VolumeX className="w-5 h-5 text-gray-500 shrink-0" />
              )}
              <div>
                <p className="text-sm font-bold text-white">Timer Sound Chimes</p>
                <p className="text-[11px] text-gray-400">
                  Plays soft chimes for rest &amp; HIIT cues while app is open.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ soundEnabled: !state.settings.soundEnabled })
              }
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                state.settings.soundEnabled
                  ? 'bg-emerald-500 text-black'
                  : 'bg-[#20242e] text-gray-400'
              }`}
            >
              {state.settings.soundEnabled ? 'ON' : 'OFF'}
            </button>
          </section>

          {/* Local Backup & CSV Export */}
          <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-2.5">
            <h2 className="text-sm font-bold text-white">Offline Backup &amp; Export</h2>
            <p className="text-xs text-gray-400">
              Save a JSON snapshot to iCloud Drive / Files anytime (excludes your Sheets URL &amp; secret token), or export your full log as CSV.
            </p>
            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                onClick={handleExportJson}
                className="w-full py-3 rounded-2xl bg-[#20242e] border border-[#2f3646] text-xs font-bold text-white flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Download className="w-4 h-4 text-rose-400" />
                Export JSON Backup (Share Sheet / Files)
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="w-full py-3 rounded-2xl bg-[#20242e] border border-[#2f3646] text-xs font-bold text-white flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                Export Workout Log CSV
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3 rounded-2xl bg-[#20242e] border border-[#2f3646] text-xs font-bold text-gray-200 flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Upload className="w-4 h-4 text-gray-400" />
                Restore From JSON Backup
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </section>

          {/* Danger Zone: Reset */}
          <section className="p-4 rounded-3xl bg-[#171a21] border border-[#2a303d] space-y-2">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="w-full py-2.5 rounded-xl text-xs font-semibold text-gray-500 hover:text-rose-400"
              >
                Reset All Local Data...
              </button>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-rose-300 font-semibold text-center">
                  Delete all logged workouts &amp; reset to Week 1 Day 1?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="py-2.5 rounded-xl bg-[#20242e] text-xs font-bold text-gray-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetAllData();
                      setConfirmReset(false);
                      notify('All local data cleared.');
                    }}
                    className="py-2.5 rounded-xl bg-rose-600 text-xs font-bold text-white"
                  >
                    Yes, Reset
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <RpeGuideSheet open={showRpeGuide} onClose={() => setShowRpeGuide(false)} />
    </div>
  );
};
