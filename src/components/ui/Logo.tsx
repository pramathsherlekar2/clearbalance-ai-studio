interface LogoProps {
  variant?: 'auth' | 'sidebar' | 'loading' | 'compact';
  className?: string;
}

export function Logo({ variant = 'sidebar', className = '' }: LogoProps) {
  if (variant === 'auth') {
    return (
      <div className={`flex flex-col items-center ${className}`}>
        <div className="bg-[#FAF6EC] rounded-2xl p-3 border border-[#DFD5C3] shadow-sm inline-flex items-center justify-center">
          <img
            src="/assets/clearbalance-logo.jpg"
            alt="ClearBalance — Understand Your Money. Grow Your Future."
            className="w-40 h-40 object-contain rounded-xl"
          />
        </div>
      </div>
    );
  }

  if (variant === 'loading') {
    return (
      <div className={`flex flex-col items-center gap-4 ${className}`}>
        <div className="bg-[#FAF6EC] rounded-2xl p-4 border border-[#DFD5C3] shadow-sm animate-pulse">
          <img
            src="/assets/clearbalance-logo.jpg"
            alt="ClearBalance"
            className="w-32 h-32 object-contain rounded-xl"
          />
        </div>
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div className={`inline-flex items-center gap-2.5 ${className}`}>
        <div className="bg-[#FAF6EC] rounded-lg p-1 border border-[#DFD5C3] shrink-0">
          <img
            src="/assets/clearbalance-logo.jpg"
            alt="ClearBalance"
            className="w-8 h-8 object-contain rounded"
          />
        </div>
        <span className="font-serif font-semibold text-[#5A3E2B] text-base tracking-tight">
          ClearBalance
        </span>
      </div>
    );
  }

  // Sidebar variant: official original logo artwork clearly visible on warm-ivory container inside walnut-brown sidebar
  return (
    <div className={`w-full ${className}`}>
      <div className="bg-[#FAF6EC] rounded-xl px-3 py-2.5 flex items-center justify-center shadow-sm border border-[#E5DCCB]">
        <img
          src="/assets/clearbalance-logo.jpg"
          alt="ClearBalance — Understand Your Money. Grow Your Future."
          className="h-20 w-auto object-contain"
        />
      </div>
    </div>
  );
}
