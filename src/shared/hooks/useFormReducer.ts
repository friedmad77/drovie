import { useReducer, useCallback } from 'react';

// Generic form state interface
interface FormState<T = Record<string, unknown>> {
  values: T;
  errors: Partial<Record<keyof T, string>>;
  touched: Partial<Record<keyof T, boolean>>;
  isSubmitting: boolean;
  isValid: boolean;
  isDirty: boolean;
}

// Form action types
type FormAction<T> =
  | { type: 'SET_FIELD_VALUE'; payload: { field: keyof T; value: T[keyof T] } }
  | { type: 'SET_FIELD_ERROR'; payload: { field: keyof T; error: string } }
  | { type: 'CLEAR_FIELD_ERROR'; payload: { field: keyof T } }
  | { type: 'SET_FIELD_TOUCHED'; payload: { field: keyof T } }
  | { type: 'SET_ERRORS'; payload: Partial<Record<keyof T, string>> }
  | { type: 'CLEAR_ERRORS' }
  | { type: 'SET_SUBMITTING'; payload: boolean }
  | { type: 'SET_VALUES'; payload: Partial<T> }
  | { type: 'RESET_FORM'; payload?: Partial<T> }
  | { type: 'VALIDATE_FIELD'; payload: { field: keyof T; validator: (value: T[keyof T]) => string | undefined } };

// Create initial form state
function createInitialFormState<T>(initialValues: T): FormState<T> {
  return {
    values: initialValues,
    errors: {},
    touched: {},
    isSubmitting: false,
    isValid: true,
    isDirty: false,
  };
}

// Form reducer
function formReducer<T>(state: FormState<T>, action: FormAction<T>): FormState<T> {
  switch (action.type) {
    case 'SET_FIELD_VALUE': {
      const newValues = {
        ...state.values,
        [action.payload.field]: action.payload.value,
      };
      
      return {
        ...state,
        values: newValues,
        isDirty: true,
        // Clear field error when value changes
        errors: {
          ...state.errors,
          [action.payload.field]: undefined,
        },
      };
    }
    
    case 'SET_FIELD_ERROR':
      return {
        ...state,
        errors: {
          ...state.errors,
          [action.payload.field]: action.payload.error,
        },
        isValid: false,
      };
    
    case 'CLEAR_FIELD_ERROR': {
      const newErrors = { ...state.errors };
      delete newErrors[action.payload.field];
      
      return {
        ...state,
        errors: newErrors,
        isValid: Object.keys(newErrors).length === 0,
      };
    }
    
    case 'SET_FIELD_TOUCHED':
      return {
        ...state,
        touched: {
          ...state.touched,
          [action.payload.field]: true,
        },
      };
    
    case 'SET_ERRORS':
      return {
        ...state,
        errors: action.payload,
        isValid: Object.keys(action.payload).length === 0,
      };
    
    case 'CLEAR_ERRORS':
      return {
        ...state,
        errors: {},
        isValid: true,
      };
    
    case 'SET_SUBMITTING':
      return {
        ...state,
        isSubmitting: action.payload,
      };
    
    case 'SET_VALUES':
      return {
        ...state,
        values: {
          ...state.values,
          ...action.payload,
        },
        isDirty: true,
      };
    
    case 'RESET_FORM': {
      const resetValues = action.payload || state.values;
      return createInitialFormState(resetValues as T);
    }
    
    case 'VALIDATE_FIELD': {
      const error = action.payload.validator(state.values[action.payload.field]);
      
      if (error) {
        return {
          ...state,
          errors: {
            ...state.errors,
            [action.payload.field]: error,
          },
          isValid: false,
        };
      } else {
        const newErrors = { ...state.errors };
        delete newErrors[action.payload.field];
        
        return {
          ...state,
          errors: newErrors,
          isValid: Object.keys(newErrors).length === 0,
        };
      }
    }
    
    default:
      return state;
  }
}

// Custom hook
export function useFormReducer<T extends Record<string, unknown>>(
  initialValues: T,
  validators?: Partial<Record<keyof T, (value: T[keyof T]) => string | undefined>>
) {
  const [state, dispatch] = useReducer(formReducer<T>, createInitialFormState(initialValues));

  // Field operations
  const setFieldValue = useCallback((field: keyof T, value: T[keyof T]) => {
    dispatch({ type: 'SET_FIELD_VALUE', payload: { field, value } });
    
    // Auto-validate if validator exists
    if (validators && validators[field]) {
      const error = validators[field]!(value);
      if (error) {
        dispatch({ type: 'SET_FIELD_ERROR', payload: { field, error } });
      } else {
        dispatch({ type: 'CLEAR_FIELD_ERROR', payload: { field } });
      }
    }
  }, [validators]);

  const setFieldError = useCallback((field: keyof T, error: string) => {
    dispatch({ type: 'SET_FIELD_ERROR', payload: { field, error } });
  }, []);

  const clearFieldError = useCallback((field: keyof T) => {
    dispatch({ type: 'CLEAR_FIELD_ERROR', payload: { field } });
  }, []);

  const setFieldTouched = useCallback((field: keyof T) => {
    dispatch({ type: 'SET_FIELD_TOUCHED', payload: { field } });
  }, []);

  const validateField = useCallback((field: keyof T) => {
    if (validators && validators[field]) {
      dispatch({
        type: 'VALIDATE_FIELD',
        payload: { field, validator: validators[field]! }
      });
    }
  }, [validators]);

  // Form operations
  const setErrors = useCallback((errors: Partial<Record<keyof T, string>>) => {
    dispatch({ type: 'SET_ERRORS', payload: errors });
  }, []);

  const clearErrors = useCallback(() => {
    dispatch({ type: 'CLEAR_ERRORS' });
  }, []);

  const setSubmitting = useCallback((submitting: boolean) => {
    dispatch({ type: 'SET_SUBMITTING', payload: submitting });
  }, []);

  const setValues = useCallback((values: Partial<T>) => {
    dispatch({ type: 'SET_VALUES', payload: values });
  }, []);

  const resetForm = useCallback((newValues?: Partial<T>) => {
    dispatch({ type: 'RESET_FORM', payload: newValues });
  }, []);

  // Validate all fields
  const validateForm = useCallback(() => {
    if (!validators) return true;
    
    const errors: Partial<Record<keyof T, string>> = {};
    let isValid = true;

    Object.keys(validators).forEach((fieldKey) => {
      const field = fieldKey as keyof T;
      const validator = validators[field];
      if (validator) {
        const error = validator(state.values[field]);
        if (error) {
          errors[field] = error;
          isValid = false;
        }
      }
    });

    if (!isValid) {
      setErrors(errors);
    }

    return isValid;
  }, [state.values, validators, setErrors]);

  // Helper to get field props for input components
  const getFieldProps = useCallback((field: keyof T) => ({
    value: state.values[field] ?? '',
    onChange: (value: T[keyof T]) => setFieldValue(field, value),
    onBlur: () => {
      setFieldTouched(field);
      validateField(field);
    },
    error: state.touched[field] ? state.errors[field] : undefined,
  }), [state.values, state.touched, state.errors, setFieldValue, setFieldTouched, validateField]);

  return {
    // State
    ...state,
    
    // Field operations
    setFieldValue,
    setFieldError,
    clearFieldError,
    setFieldTouched,
    validateField,
    getFieldProps,
    
    // Form operations
    setErrors,
    clearErrors,
    setSubmitting,
    setValues,
    resetForm,
    validateForm,
  };
}

// Export types
export type { FormState, FormAction };