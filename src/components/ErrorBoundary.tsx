import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error): void {
    if (import.meta.env.DEV) {
      console.error('ErrorBoundary caught error:', error);
    }
  }

  handleReload = (): void => {
    window.location.reload();
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-[100dvh] bg-[#080a0c] text-[#f1f2ec] flex items-center justify-center p-5"
        >
          <div className="w-full max-w-[400px] rounded-[24px] border border-[#2a3830] bg-gradient-to-b from-[#131a16] to-[#0c110f] p-6 text-center space-y-4 shadow-[0_20px_50px_rgba(0,0,0,0.6)]">
            <span className="w-12 h-12 mx-auto rounded-[16px] border border-[#5a3438] bg-[#241416] text-[#e89b9b] grid place-items-center">
              <AlertTriangle size={22} />
            </span>
            <div className="space-y-1.5">
              <h1 className="text-[17px] font-bold text-[#f4ead5]">
                حدث خطأ غير متوقع
              </h1>
              <p className="text-[12.5px] leading-[1.8] text-[#9eb0a5]">
                نعتذر عن هذا العطل المؤقت. بياناتك محفوظة بأمان، ويمكنك إعادة
                تحميل المنصة للمتابعة فورًا.
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full min-h-[46px] rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform"
            >
              <RotateCcw size={16} />
              <span>إعادة تحميل المنصة</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
