// components/Button.tsx
'use client';
import { ButtonHTMLAttributes } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  variant?: 'primary' | 'outline';
}

export function Button({ loading, children, disabled, variant = 'primary', className = '', ...props }: ButtonProps) {
  if (variant === 'outline') {
    return (
      <button
        disabled={disabled || loading}
        className={`flex items-center justify-center gap-2 h-12 px-6 rounded-full border border-current font-medium transition-opacity disabled:opacity-50 min-h-[44px] ${className}`}
        {...props}
      >
        {loading && <Spinner />}
        {children}
      </button>
    );
  }
  return (
    <button
      disabled={disabled || loading}
      className={`btn-primary ${className}`}
      {...props}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

function Spinner() {
  return (
    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
    </svg>
  );
}
