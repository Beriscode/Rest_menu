import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  size?: 'sm' | 'md' | 'lg';
  icon?: string;
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({ 
  children, 
  variant = 'primary', 
  size = 'md', 
  icon, 
  isLoading,
  className = '', 
  ...props 
}) => {
  const baseStyles = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#0a120e] disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer";

  const variants = {
    primary: "bg-brand-600 text-white border border-brand-700 hover:bg-brand-700 focus-visible:ring-brand-600 dark:bg-[#84cc16] dark:text-[#0a140d] dark:border-[#65a30d] dark:hover:bg-[#9be034] dark:focus-visible:ring-[#84cc16]",
    secondary: "bg-white text-slate-900 border border-border hover:bg-slate-100 hover:border-slate-400 focus-visible:ring-brand-600 dark:bg-[#16241d] dark:text-slate-100 dark:border-[#324a3e] dark:hover:bg-[#1e3127] dark:focus-visible:ring-[#84cc16]",
    danger: "bg-red-700 text-white border border-red-800 hover:bg-red-800 focus-visible:ring-red-700 dark:bg-red-600 dark:border-red-500 dark:hover:bg-red-500",
    success: "bg-emerald-700 text-white border border-emerald-800 hover:bg-emerald-800 focus-visible:ring-emerald-700 dark:bg-emerald-600 dark:border-emerald-500 dark:hover:bg-emerald-500",
    ghost: "text-slate-700 hover:bg-slate-200/70 hover:text-slate-950 focus-visible:ring-brand-600 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white",
  };

  const sizes = {
    sm: "h-8 px-2.5 text-xs",
    md: "h-9 px-3.5 text-sm",
    lg: "h-10 px-4 text-sm",
  };

  return (
    <button 
      className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={isLoading || props.disabled}
      {...props}
    >
      {isLoading ? (
        <i className="fas fa-circle-notch fa-spin text-xs shrink-0" />
      ) : icon ? (
        <i className={`fas ${icon} text-xs shrink-0`} />
      ) : null}
      {children}
    </button>
  );
};