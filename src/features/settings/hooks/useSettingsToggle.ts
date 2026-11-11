import { useCallback } from 'react';
import { Setting } from '../../../shared/types/settings';

interface UseSettingsToggleOptions {
  /** Settings array from parent component */
  settings: Setting[];
  /** Form data with current changes */
  formData?: Record<string, string>;
  /** Function to handle setting changes */
  onSettingChange: (key: string, value: string) => void;
  /** Whether the form is currently loading */
  loading?: boolean;
}

interface UseSettingsToggleReturn {
  /** Get the current value of a toggle setting */
  getToggleValue: (key: string) => boolean;
  
  /** Toggle a boolean setting */
  handleToggle: (key: string) => void;
  
  /** Get toggle props for consistent styling */
  getToggleProps: (key: string) => {
    checked: boolean;
    disabled: boolean;
    onChange: () => void;
    className: string;
  };
}

/**
 * Custom hook for managing settings toggle controls.
 * 
 * Consolidates the common pattern of enable/disable toggles found across
 * settings components like JackettSettings, PutioSettings, etc.
 * 
 * Features:
 * - Consistent toggle state management
 * - Form data prioritization over saved settings
 * - Disabled state during loading
 * - Consistent styling classes
 * 
 * @example
 * ```tsx
 * const { getToggleValue, handleToggle, getToggleProps } = useSettingsToggle({
 *   settings,
 *   formData,
 *   onSettingChange,
 *   loading
 * });
 * 
 * const isEnabled = getToggleValue('putio_enabled');
 * 
 * // Or with full props:
 * <button {...getToggleProps('putio_enabled')}>
 *   <span className="toggle-indicator" />
 * </button>
 * ```
 */
export const useSettingsToggle = ({
  settings,
  formData = {},
  onSettingChange,
  loading = false
}: UseSettingsToggleOptions): UseSettingsToggleReturn => {
  
  const getToggleValue = useCallback((key: string): boolean => {
    // Prioritize form data over saved settings
    if (formData[key] !== undefined) {
      return formData[key] === 'true';
    }
    
    const setting = settings.find(s => s.key === key);
    return setting?.value === 'true';
  }, [settings, formData]);

  const handleToggle = useCallback((key: string) => {
    const currentValue = getToggleValue(key);
    onSettingChange(key, currentValue ? 'false' : 'true');
  }, [getToggleValue, onSettingChange]);

  const getToggleProps = useCallback((key: string) => {
    const checked = getToggleValue(key);
    
    return {
      checked,
      disabled: loading,
      onChange: () => handleToggle(key),
      className: `relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-plex-orange focus:ring-offset-2 ${
        checked ? 'bg-plex-orange' : 'bg-gray-600'
      } ${loading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`
    };
  }, [getToggleValue, handleToggle, loading]);

  return {
    getToggleValue,
    handleToggle, 
    getToggleProps
  };
};