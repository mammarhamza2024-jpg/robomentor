import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FIREBASE_CONSOLE_DB_URL } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const msg = this.state.message || '';
    const isQuotaError =
      msg.includes('Quota exceeded') ||
      msg.includes('Free daily read units');
    const isFirestoreError =
      isQuotaError ||
      msg.includes('operationType') ||
      msg.includes('authInfo') ||
      /firestore|firebase|permission-denied|insufficient permissions/i.test(msg);

    const heading = isFirestoreError
      ? 'Workspace Persistence Error'
      : 'Workspace Render Error';
    const description = isQuotaError
      ? 'Your Firestore free-tier daily quota was exceeded. Quota resets tomorrow, or you can inspect your database usage in the Firebase Console.'
      : isFirestoreError
      ? 'An error occurred while syncing with Firebase Firestore.'
      : 'An unexpected interface error occurred while rendering this view. Your saved projects remain safe.';

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-red-200 rounded-xl p-6 space-y-4 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <h1 className="text-base font-semibold text-slate-900">
                {heading}
              </h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                {description}
              </p>
            </div>
          </div>

          {isQuotaError && (
            <div className="text-xs bg-amber-50 border border-amber-200 rounded-md p-3 text-amber-950">
              <a
                href={FIREBASE_CONSOLE_DB_URL}
                target="_blank"
                rel="noreferrer"
                className="underline font-medium"
              >
                Open Firestore Database Usage & Upgrade Options
              </a>
            </div>
          )}

          <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-48 whitespace-pre-wrap break-words">
            {this.state.message}
          </pre>

          <div className="flex items-center justify-end gap-2">
            {!isFirestoreError && (
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
              >
                <span>Try Recovering View</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reload Workspace</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
