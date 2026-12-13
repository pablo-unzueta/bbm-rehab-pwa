import React from 'react';
import { AlertTriangle, Download, RotateCcw, Trash2 } from 'lucide-react';

const STORAGE_KEY = 'bbm_rehab_express_state_v1';
const DB_NAME = 'bbm_rehab_express_db';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  confirmReset: boolean;
  exportStatus: string | null;
  resetting: boolean;
}

function deleteIndexedDbSafely(): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise<void>((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      resolve();
    };
    const timer = window.setTimeout(done, 800);
    try {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => {
        window.clearTimeout(timer);
        done();
      };
      req.onerror = () => {
        window.clearTimeout(timer);
        done();
      };
      req.onblocked = () => {
        window.clearTimeout(timer);
        done();
      };
    } catch {
      window.clearTimeout(timer);
      done();
    }
  });
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      confirmReset: false,
      exportStatus: null,
      resetting: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected application error',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // Preserve stack details in devtools for debugging
    console.error('BBM Rehab ErrorBoundary caught error:', error, info);
  }

  handleExportRawLocalData = (): void => {
    try {
      let raw: string | null = null;
      if (typeof localStorage !== 'undefined') {
        raw = localStorage.getItem(STORAGE_KEY);
      }
      const dateTag = new Date().toISOString().slice(0, 10);
      const filename = `bbm-rehab-raw-local-data-${dateTag}.json`;
      const content =
        raw !== null && raw.length > 0
          ? raw
          : JSON.stringify(
              {
                exportedAt: new Date().toISOString(),
                storageKey: STORAGE_KEY,
                rawLocalStorage: null,
                error: this.state.errorMessage,
              },
              null,
              2
            );

      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      this.setState({
        exportStatus:
          raw !== null && raw.length > 0
            ? `Downloaded raw local data (${filename}).`
            : `No localStorage snapshot found; downloaded diagnostic file (${filename}).`,
      });
    } catch (err) {
      this.setState({
        exportStatus: `Could not export raw local data: ${(err as Error)?.message || 'Storage unavailable'}`,
      });
    }
  };

  handleResetLocalState = async (): Promise<void> => {
    this.setState({ resetting: true });
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors and continue clearing IndexedDB
    }
    await deleteIndexedDbSafely();
    window.location.reload();
  };

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { errorMessage, confirmReset, exportStatus, resetting } = this.state;

    return (
      <div className="min-h-screen bg-[#0f1115] text-[#f3f4f6] safe-top safe-bottom flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md rounded-3xl bg-[#171a21] border border-[#2a303d] p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
            </div>
            <div className="space-y-1">
              <h1 className="text-base font-bold text-white">
                App Recovery Screen
              </h1>
              <p className="text-xs text-gray-300 leading-relaxed">
                BBM Rehab ran into an unexpected error while rendering. Your
                workout history is stored locally on this device — export a copy
                first if you want a backup before resetting.
              </p>
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleExportRawLocalData}
              className="w-full py-3 px-4 rounded-2xl bg-[#20242e] border border-[#343c4e] text-sm font-bold text-white inline-flex items-center justify-center gap-2 active:scale-[0.99]"
            >
              <Download className="w-4 h-4 text-emerald-400" />
              Export Raw Local Data
            </button>

            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-3 px-4 rounded-2xl bg-[#20242e] border border-[#2a303d] text-sm font-semibold text-gray-200 inline-flex items-center justify-center gap-2 active:scale-[0.99]"
            >
              <RotateCcw className="w-4 h-4 text-sky-400" />
              Try Reloading App
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => this.setState({ confirmReset: true })}
                className="w-full py-3 px-4 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-sm font-bold text-rose-200 inline-flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Trash2 className="w-4 h-4 text-rose-400" />
                Reset Corrupted Local State
              </button>
            ) : (
              <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/40 space-y-2.5">
                <p className="text-xs text-rose-200 leading-snug">
                  This clears localStorage and IndexedDB on this device and
                  reloads a clean app state. Export raw data above first if
                  needed.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => this.setState({ confirmReset: false })}
                    className="py-2.5 rounded-xl bg-[#20242e] border border-[#2f3646] text-xs font-semibold text-gray-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => {
                      void this.handleResetLocalState();
                    }}
                    className="py-2.5 rounded-xl bg-rose-600 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {resetting ? 'Resetting...' : 'Confirm Reset'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {exportStatus && (
            <p className="text-xs text-emerald-300 bg-[#11141a] border border-[#242a38] rounded-xl px-3 py-2">
              {exportStatus}
            </p>
          )}

          {errorMessage && (
            <details className="pt-1 border-t border-[#242a38]">
              <summary className="text-[11px] font-semibold text-gray-400 cursor-pointer select-none">
                Technical details
              </summary>
              <pre className="mt-2 p-2.5 rounded-xl bg-[#0a0c10] border border-[#242a38] text-[11px] text-gray-400 whitespace-pre-wrap break-words">
                {errorMessage}
              </pre>
            </details>
          )}
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
