interface VerifiedBadgeProps {
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VerifiedBadgeProps['size']>, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
};

export function VerifiedBadge({ size = 'sm', className = '' }: VerifiedBadgeProps) {
  return (
    <span
      className={`group relative inline-flex shrink-0 items-center justify-center align-middle ${className}`}
      title="Verified Owner"
      aria-label="Verified Owner"
      role="img"
      tabIndex={0}
    >
      <svg
        viewBox="0 0 24 24"
        className={`${SIZE_CLASSES[size]} text-[#1D9BF0]`}
        fill="none"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10.5" fill="currentColor" />
        <path
          d="M7.6 12.4L10.6 15.4L16.7 9.1"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#1D222B] px-2 py-1 text-[11px] font-semibold text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        Verified Owner
      </span>
    </span>
  );
}
