import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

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
      message: error?.message || 'An unexpected interface error occurred.',
    };
  }

  override componentDidCatch(error: Error): void {
    console.error('GARUDA PACKS UI error:', error);
  }

  private handleReload = () => {
    window.location.reload();
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F4] p-6 text-[#283226]">
        <div className="w-full max-w-md rounded-[12px] border border-[#E4E8DC] bg-white p-6">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[#FDECEA] text-[#A63D32]">
              <AlertTriangle size={20} strokeWidth={2} />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5F665A]">
                GARUDA PACKS
              </p>
              <h1 className="text-base font-bold text-[#283226]">
                Something went wrong
              </h1>
            </div>
          </div>

          <p className="mb-3 text-sm text-[#5F665A]">
            This screen could not be displayed cleanly. Your saved shop data is safe. Click Reload
            below to continue.
          </p>

          <div className="mb-5 rounded-[8px] border border-[#E4E8DC] bg-[#F8F9F4] px-3 py-2 font-mono text-xs text-[#283226]">
            {this.state.message}
          </div>

          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[8px] bg-[#556B2F] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#3F5125] focus:outline-none focus:ring-2 focus:ring-[#556B2F]/40"
          >
            <RotateCw size={16} strokeWidth={2} />
            Reload Application
          </button>
        </div>
      </div>
    );
  }
}
