import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown } from './icons';

export interface SplitButtonItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

interface SplitButtonDropdownProps {
  primary: SplitButtonItem;
  items: SplitButtonItem[];
}

/** Generic M3-style split button with a primary link and a dropdown of secondary links */
export const SplitButtonDropdown: React.FC<SplitButtonDropdownProps> = ({ primary, items }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-flex">
      {/* Leading button - primary action */}
      <a
        href={primary.href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 pl-3.5 pr-3 py-1.5 rounded-l-full bg-white/10 border border-r-0 border-white/15 text-gray-300 hover:text-white hover:bg-white/[0.18] text-xs font-medium transition-colors"
      >
        {primary.icon}
        {primary.label}
      </a>
      {/* Trailing button - dropdown trigger */}
      <button
        onClick={() => setOpen(v => !v)}
        className={`inline-flex items-center px-2 py-1.5 rounded-r-full border border-white/15 text-gray-300 hover:text-white hover:bg-white/[0.18] transition-colors ${open ? 'bg-white/[0.18] text-white' : 'bg-white/10'}`}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {/* Dropdown menu */}
      {open && (
        <div className="absolute left-0 top-full mt-1 z-50 min-w-[180px] rounded-xl bg-[#2a2a2e] border border-white/15 shadow-xl shadow-black/40 py-1 animate-fade-in">
          {items.map((link) => (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-gray-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              {link.icon}
              {link.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
};

SplitButtonDropdown.displayName = 'SplitButtonDropdown';
