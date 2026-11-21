import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected application error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      let displayMsg = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          displayMsg = `${parsed.error} (${parsed.operationType ?? 'operation'} on ${parsed.path ?? 'record'})`;
        }
      } catch {
        // non-json error
      }
      return (
        <div className="min-h-screen bg-[#F7F3EA] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#EDE5D6] border border-[#D7CBB6] rounded-2xl p-8 text-[#3B281B] shadow-sm">
            <h2 className="text-xl font-bold text-[#5A3E2B] mb-2">Something went wrong</h2>
            <p className="text-sm text-[#6B5342] mb-6 leading-relaxed">{displayMsg}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-[#5A3E2B] text-[#F7F3EA] text-sm font-medium hover:bg-[#432D1E] transition-colors"
            >
              Reload ClearBalance
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
