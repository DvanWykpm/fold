import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';

const CONTROL_BASE =
  'w-full rounded-xl border border-k-border-control/70 bg-k-surface text-k-ink placeholder:text-k-ink-muted transition-colors hover:border-k-border-control disabled:opacity-50 aria-[invalid=true]:border-k-neg';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = '', ...props }, ref) {
    return <input ref={ref} className={`${CONTROL_BASE} h-9 px-3 text-xs ${className}`} {...props} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className = '', children, ...props }, ref) {
    return (
      <select ref={ref} className={`${CONTROL_BASE} h-9 px-2.5 text-xs ${className}`} {...props}>
        {children}
      </select>
    );
  },
);

interface FieldProps {
  label: string;
  hint?: string;
  error?: string | null;
  className?: string;
  children: (inputProps: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode;
}

export function Field({ label, hint, error, className = '', children }: FieldProps) {
  const id = useId();
  const descId = hint || error ? `${id}-desc` : undefined;

  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={id} className="block text-xs font-medium text-k-ink-2">
        {label}
      </label>
      {children({
        id,
        'aria-describedby': descId,
        'aria-invalid': error ? true : undefined,
      })}
      {error ? (
        <p id={descId} role="alert" className="text-[11px] font-medium text-k-neg">
          {error}
        </p>
      ) : hint ? (
        <p id={descId} className="text-[11px] text-k-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
