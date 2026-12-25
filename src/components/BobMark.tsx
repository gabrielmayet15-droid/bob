import React from 'react';

interface BobMarkProps {
  size?: number;
  className?: string;
}

export const BobMark: React.FC<BobMarkProps> = ({ size = 32, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="bobMarkGrad" x1="2" y1="4" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="4"
        width="32"
        height="30"
        rx="14"
        fill="url(#bobMarkGrad)"
      />
      <path
        d="M18 4C18 4 19 1.5 22 2"
        stroke="#10B981"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="13.5" cy="18" r="2.1" fill="#FFFFFF" />
      <circle cx="22.5" cy="18" r="2.1" fill="#FFFFFF" />
      <path
        d="M14.5 23C15.5 24.3 17 24.8 18 24.8C19 24.8 20.5 24.3 21.5 23"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
};
