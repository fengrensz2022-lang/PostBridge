import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
// Local, composable shadcn/ui-style primitives with native keyboard semantics.
export function Button({
  className = '',
  variant = 'default',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'outline' | 'ghost' }) {
  return <button data-slot="button" className={`ui-button ui-button-${variant} ${className}`} {...props} />;
}
export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input data-slot="input" className={`ui-input ${className}`} {...props} />;
}
export function Badge({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span data-slot="badge" className={`ui-badge ${className}`}>
      {children}
    </span>
  );
}
export function TikTokMark({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.6 1.5c.3 2.7 1.8 4.3 4.4 4.5v4.1a10 10 0 0 1-4.3-1v7.3a6.8 6.8 0 1 1-5.9-6.7v4.2a2.7 2.7 0 1 0 1.7 2.5V1.5h4.1Z" />
    </svg>
  );
}
