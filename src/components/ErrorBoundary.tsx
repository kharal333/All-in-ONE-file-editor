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
    return { hasError: true, message: error.message || 'Unexpected studio error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917] flex items-center justify-center p-6">
          <div className="print-card print-shadow max-w-lg w-full p-8">
            <h2 className="font-editorial text-2xl font-semibold mb-2">Studio Engine Interrupted</h2>
            <p className="text-sm text-[#57534E] mb-4">
              A local browser operation encountered an unexpected error. Your files remain safely on your device.
            </p>
            <p className="font-mono-tech text-xs bg-[#F3EFEA] border border-[#E2DCD5] p-3 mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="print-btn bg-[#EA580C] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
            >
              Reset Studio View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
