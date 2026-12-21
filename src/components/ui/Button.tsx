import { forwardRef, type ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-k-accent text-white hover:bg-k-accent-hover border border-transparent',
  secondary:
    'bg-k-surface text-k-ink border border-k-border-control/70 hover:border-k-accent-text hover:bg-k-surface-alt/50',
  ghost: 'bg-transparent text-k-ink-2 border border-transparent hover:bg-k-hover hover:text-k-ink',
  danger: 'bg-k-neg-solid text-white hover:bg-k-neg-solid-hover border border-transparent',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
  md: 'h-9 px-4 text-xs rounded-xl gap-1.5',
  lg: 'h-10 px-5 text-sm rounded-xl gap-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', type = 'button', className = '', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center font-semibold transition-colors whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none active:scale-[0.985] ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    />
  );
});
