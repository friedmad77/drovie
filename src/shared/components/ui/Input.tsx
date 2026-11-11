import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(({
  label,
  error,
  className = '',
  ...props
}, ref) => {
  return (
    <div className="w-full">
      {label && (
        <label className="block text-sm font-medium text-white mb-1">
          {label}
        </label>
      )}
      <input
        ref={ref}
        className={`w-full px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-plex-orange focus:border-transparent transition-all duration-200 placeholder-gray-400 border-2 ${
          error
            ? 'bg-gray-700 border-red-500 text-white'
            : props.disabled
            ? 'bg-gray-800 border-gray-700 text-gray-400 cursor-not-allowed'
            : 'bg-gray-700 border-gray-600 text-white'
        } ${className}`}
        {...props}
      />
      {error && (
        <p className="mt-1 text-sm text-red-300">{error}</p>
      )}
    </div>
  );
});

Input.displayName = 'Input';