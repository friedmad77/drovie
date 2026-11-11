import React, { useRef, useCallback, useState } from 'react';

interface RangeSliderProps {
  min: number;
  max: number;
  value: [number, number];
  onChange: (value: [number, number]) => void;
  step?: number;
  label?: string;
  formatValue?: (value: number) => string;
  disabled?: boolean;
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  min,
  max,
  value,
  onChange,
  step = 1,
  label,
  formatValue = (val) => val.toString(),
  disabled = false
}) => {
  const [minVal, maxVal] = value;
  const sliderRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState<'min' | 'max' | null>(null);
  
  const getPercent = (value: number) => {
    return ((value - min) / (max - min)) * 100;
  };
  
  const getValueFromPercent = useCallback((percent: number) => {
    const value = min + (percent / 100) * (max - min);
    return Math.round(value / step) * step;
  }, [min, max, step]);
  
  const getValueFromMouseEvent = useCallback((e: MouseEvent | React.MouseEvent) => {
    if (!sliderRef.current) return min;
    
    const rect = sliderRef.current.getBoundingClientRect();
    const percent = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    return getValueFromPercent(percent);
  }, [min, getValueFromPercent]);
  
  const handleTrackClick = useCallback((e: React.MouseEvent) => {
    if (disabled || isDragging) return;
    
    const clickValue = getValueFromMouseEvent(e);
    
    // Determine which slider is closer to the click
    const distanceToMin = Math.abs(clickValue - minVal);
    const distanceToMax = Math.abs(clickValue - maxVal);
    
    if (distanceToMin <= distanceToMax) {
      // Move min slider
      const newMin = Math.min(Math.max(clickValue, min), maxVal - step);
      onChange([newMin, maxVal]);
    } else {
      // Move max slider
      const newMax = Math.max(Math.min(clickValue, max), minVal + step);
      onChange([minVal, newMax]);
    }
  }, [minVal, maxVal, min, max, step, onChange, disabled, isDragging, getValueFromMouseEvent]);
  
  const handleMouseDown = useCallback((type: 'min' | 'max') => (e: React.MouseEvent) => {
    if (disabled) return;
    
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(type);
    
    const handleMouseMove = (e: MouseEvent) => {
      const newValue = getValueFromMouseEvent(e);
      
      if (type === 'min') {
        const newMin = Math.min(Math.max(newValue, min), maxVal - step);
        onChange([newMin, maxVal]);
      } else {
        const newMax = Math.max(Math.min(newValue, max), minVal + step);
        onChange([minVal, newMax]);
      }
    };
    
    const handleMouseUp = () => {
      setIsDragging(null);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, [disabled, min, max, step, minVal, maxVal, onChange, getValueFromMouseEvent]);
  
  const handleMinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newMin = Math.min(Number(e.target.value), maxVal - step);
    onChange([newMin, maxVal]);
  };
  
  const handleMaxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newMax = Math.max(Number(e.target.value), minVal + step);
    onChange([minVal, newMax]);
  };
  
  const minPercent = getPercent(minVal);
  const maxPercent = getPercent(maxVal);
  
  return (
    <div className={`space-y-3 ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      {label && (
        <div className="flex justify-between items-center">
          <span className="text-sm font-medium text-gray-300">{label}</span>
          <span className="text-sm text-gray-400">
            {formatValue(minVal)} - {formatValue(maxVal)}
          </span>
        </div>
      )}
      
      <div className="relative" ref={sliderRef}>
        {/* Track */}
        <div 
          className="h-2 bg-plex-gray rounded-lg relative cursor-pointer"
          onClick={handleTrackClick}
        >
          {/* Active range */}
          <div
            className="absolute h-2 bg-plex-orange rounded-lg pointer-events-none"
            style={{
              left: `${minPercent}%`,
              width: `${maxPercent - minPercent}%`
            }}
          />
        </div>
        
        {/* Min slider thumb */}
        <div
          className={`absolute top-1/2 transform -translate-y-1/2 -translate-x-1/2 w-5 h-5 bg-plex-orange rounded-full border-2 border-plex-black cursor-grab shadow-lg hover:bg-yellow-400 transition-colors ${
            isDragging === 'min' ? 'cursor-grabbing scale-110' : ''
          }`}
          style={{
            left: `${minPercent}%`,
            zIndex: isDragging === 'min' ? 30 : 20
          }}
          onMouseDown={handleMouseDown('min')}
        >
          {/* Min value label */}
          <div className="absolute -top-8 left-1/2 transform -translate-x-1/2 px-2 py-1 bg-plex-black text-white text-xs rounded shadow-lg whitespace-nowrap">
            {formatValue(minVal)}
          </div>
        </div>
        
        {/* Max slider thumb */}
        <div
          className={`absolute top-1/2 transform -translate-y-1/2 -translate-x-1/2 w-5 h-5 bg-plex-orange rounded-full border-2 border-plex-black cursor-grab shadow-lg hover:bg-yellow-400 transition-colors ${
            isDragging === 'max' ? 'cursor-grabbing scale-110' : ''
          }`}
          style={{
            left: `${maxPercent}%`,
            zIndex: isDragging === 'max' ? 30 : 20
          }}
          onMouseDown={handleMouseDown('max')}
        >
          {/* Max value label */}
          <div className="absolute -top-8 left-1/2 transform -translate-x-1/2 px-2 py-1 bg-plex-black text-white text-xs rounded shadow-lg whitespace-nowrap">
            {formatValue(maxVal)}
          </div>
        </div>
        
        {/* Hidden range inputs for accessibility */}
        <input
          type="range"
          min={min}
          max={max}
          value={minVal}
          step={step}
          onChange={handleMinChange}
          disabled={disabled}
          className="absolute top-0 w-full h-2 opacity-0 cursor-pointer"
          style={{ zIndex: 1 }}
          aria-label={`Minimum ${label || 'value'}`}
        />
        
        <input
          type="range"
          min={min}
          max={max}
          value={maxVal}
          step={step}
          onChange={handleMaxChange}
          disabled={disabled}
          className="absolute top-0 w-full h-2 opacity-0 cursor-pointer"
          style={{ zIndex: 1 }}
          aria-label={`Maximum ${label || 'value'}`}
        />
      </div>
    </div>
  );
};