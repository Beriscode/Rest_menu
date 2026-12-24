import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  showDetails: boolean;
  copied: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    showDetails: false,
    copied: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[Global ErrorBoundary] Uncaught runtime exception:', error);
    console.error('[Global ErrorBoundary] Component Stack:', errorInfo.componentStack);
    this.setState({ errorInfo });

    const msg = error?.message || '';
    const isStaleChunkOrHookMismatch =
      msg.includes("reading 'useState'") ||
      msg.includes('Invalid hook call') ||
      msg.includes('Failed to fetch dynamically imported module');

    if (isStaleChunkOrHookMismatch) {
      try {
        if (!sessionStorage.getItem('irsw_auto_recovered')) {
          sessionStorage.setItem('irsw_auto_recovered', '1');
          void this.purgeBrowserCachesAndReload();
        }
      } catch {
        // Ignore sessionStorage restrictions
      }
    }
  }

  private purgeBrowserCachesAndReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(r => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch (e) {
      console.warn('Failed to purge browser caches:', e);
    }
    window.location.reload();
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetCache = async () => {
    try {
      localStorage.clear();
      sessionStorage.clear();
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(r => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch (e) {
      console.warn('Failed to clear storage:', e);
    }
    window.location.replace(window.location.origin);
  };

  private handleTryRecover = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      showDetails: false,
      copied: false,
    });
  };

  private handleToggleDetails = () => {
    this.setState((prev) => ({ showDetails: !prev.showDetails }));
  };

  private handleCopyDiagnostics = () => {
    const { error, errorInfo } = this.state;
    const diagnostics = [
      `Rest_Menu System Diagnostics Log`,
      `Timestamp: ${new Date().toISOString()}`,
      `URL: ${window.location.href}`,
      `Error: ${error?.name || 'Error'}: ${error?.message || 'Unknown error'}`,
      `Stack Trace:\n${error?.stack || 'N/A'}`,
      `Component Stack:\n${errorInfo?.componentStack || 'N/A'}`,
    ].join('\n\n');

    navigator.clipboard.writeText(diagnostics).then(() => {
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2500);
    }).catch((err) => {
      console.warn('Failed to copy diagnostics:', err);
    });
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const { error, errorInfo, showDetails, copied } = this.state;

      return (
        <div className="min-h-screen w-full bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6 md:p-8 font-sans">
          <div className="max-w-2xl w-full bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            
            {/* Header / Banner */}
            <div className="bg-gradient-to-r from-red-900/40 via-slate-900 to-indigo-950/40 p-6 sm:p-8 border-b border-slate-800 relative">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center shrink-0 shadow-lg">
                  <i className="fas fa-triangle-exclamation text-2xl"></i>
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20">
                      System Recovery Mode
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                      Runtime Exception
                    </span>
                  </div>
                  <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                    An Unexpected Error Occurred
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1 leading-relaxed">
                    The system encountered an unhandled exception. Your session data remains preserved where possible.
                  </p>
                </div>
              </div>
            </div>

            {/* Error Message Box */}
            <div className="p-6 sm:p-8 space-y-6">
              <div className="p-4 bg-slate-950/60 border border-slate-800/80 rounded-xl">
                <div className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500 mb-1">
                  Error Details
                </div>
                <div className="font-mono text-sm text-red-300 break-words font-semibold">
                  {error?.name ? `${error.name}: ` : ''}{error?.message || 'Unknown runtime error'}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  onClick={this.handleReload}
                  className="w-full px-4 py-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black uppercase tracking-wider rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
                >
                  <i className="fas fa-rotate"></i>
                  Reload App
                </button>

                <button
                  onClick={this.handleTryRecover}
                  className="w-full px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-black uppercase tracking-wider rounded-xl border border-slate-700 transition-all flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
                >
                  <i className="fas fa-arrows-to-dot"></i>
                  Attempt Recovery
                </button>

                <button
                  onClick={this.handleResetCache}
                  className="w-full px-4 py-3 bg-red-950/40 hover:bg-red-900/60 text-red-300 text-xs font-black uppercase tracking-wider rounded-xl border border-red-900/40 transition-all flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
                >
                  <i className="fas fa-trash-can"></i>
                  Clear Cache
                </button>
              </div>

              {/* Diagnostics Toggle */}
              <div className="pt-2 border-t border-slate-800/80">
                <div className="flex items-center justify-between">
                  <button
                    onClick={this.handleToggleDetails}
                    className="text-xs font-bold text-slate-400 hover:text-white flex items-center gap-2 transition-colors cursor-pointer py-1"
                  >
                    <i className="fas fa-bug text-indigo-400"></i>
                    <span>{showDetails ? 'Hide Technical Diagnostics' : 'Show Technical Diagnostics'}</span>
                    <i className={`fas ${showDetails ? 'fa-chevron-up' : 'fa-chevron-down'} text-[10px] text-slate-500`}></i>
                  </button>

                  {showDetails && (
                    <button
                      onClick={this.handleCopyDiagnostics}
                      className="text-[11px] font-bold text-indigo-400 hover:text-indigo-300 flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <i className={`fas ${copied ? 'fa-check text-emerald-400' : 'fa-copy'}`}></i>
                      <span>{copied ? 'Copied to Clipboard' : 'Copy Stack Trace'}</span>
                    </button>
                  )}
                </div>

                {/* Diagnostics Panel */}
                {showDetails && (
                  <div className="mt-4 p-4 bg-slate-950 rounded-xl border border-slate-800 text-xs font-mono text-slate-300 space-y-3 overflow-hidden">
                    <div>
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                        JavaScript Stack Trace
                      </div>
                      <div className="max-h-48 overflow-auto p-3 bg-slate-900/80 rounded-lg text-slate-300 text-[11px] leading-relaxed whitespace-pre-wrap select-all border border-slate-800/50">
                        {error?.stack || 'No stack trace available.'}
                      </div>
                    </div>

                    {errorInfo?.componentStack && (
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                          React Component Tree
                        </div>
                        <div className="max-h-40 overflow-auto p-3 bg-slate-900/80 rounded-lg text-slate-400 text-[10px] leading-relaxed whitespace-pre-wrap select-all border border-slate-800/50">
                          {errorInfo.componentStack}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 sm:px-8 py-3 bg-slate-950/80 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
              <span>Rest_Menu – Intelligent Restaurant Management System</span>
              <span className="font-mono text-[10px]">v5.3.0-Production</span>
            </div>

          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
