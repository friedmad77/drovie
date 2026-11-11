import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useFormReducer } from '../../../src/shared/hooks/useFormReducer';

describe('useFormReducer', () => {
  describe('Initialization', () => {
    it('should initialize with default values', () => {
      const initialValues = { name: '', email: '' };
      const { result } = renderHook(() => useFormReducer(initialValues));

      expect(result.current.values).toEqual({ name: '', email: '' });
      expect(result.current.errors).toEqual({});
      expect(result.current.touched).toEqual({});
      expect(result.current.isValid).toBe(true);
      expect(result.current.isDirty).toBe(false);
      expect(result.current.isSubmitting).toBe(false);
    });

    it('should initialize with provided initial values', () => {
      const initialValues = { name: 'John', email: 'john@example.com' };
      const { result } = renderHook(() => useFormReducer(initialValues));

      expect(result.current.values).toEqual(initialValues);
      expect(result.current.isDirty).toBe(false);
    });
  });

  describe('Field Value Updates', () => {
    it('should update field values', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setFieldValue('name', 'John');
      });

      expect(result.current.values.name).toBe('John');
      expect(result.current.isDirty).toBe(true);
      expect(result.current.values.email).toBe('');
    });

    it('should clear field error when value changes', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      // Set an error first
      act(() => {
        result.current.setFieldError('name', 'Name is required');
      });

      expect(result.current.errors.name).toBe('Name is required');
      expect(result.current.isValid).toBe(false);

      // Update the value - should clear the error
      act(() => {
        result.current.setFieldValue('name', 'John');
      });

      expect(result.current.values.name).toBe('John');
      expect(result.current.errors.name).toBeUndefined();
    });

    it('should update multiple fields independently', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '', age: 0 })
      );

      act(() => {
        result.current.setFieldValue('name', 'John');
        result.current.setFieldValue('email', 'john@example.com');
        result.current.setFieldValue('age', 30);
      });

      expect(result.current.values).toEqual({
        name: 'John',
        email: 'john@example.com',
        age: 30,
      });
      expect(result.current.isDirty).toBe(true);
    });
  });

  describe('Field Validation', () => {
    it('should validate field with validator on value change', () => {
      const validators = {
        email: (value: string) => {
          if (!value.includes('@')) return 'Invalid email';
          return undefined;
        },
      };

      const { result } = renderHook(() =>
        useFormReducer({ email: '' }, validators)
      );

      // Set invalid email
      act(() => {
        result.current.setFieldValue('email', 'invalid');
      });

      expect(result.current.errors.email).toBe('Invalid email');
      expect(result.current.isValid).toBe(false);

      // Set valid email
      act(() => {
        result.current.setFieldValue('email', 'valid@example.com');
      });

      expect(result.current.errors.email).toBeUndefined();
      expect(result.current.isValid).toBe(true);
    });

    it('should validate field when validateField is called', () => {
      const validators = {
        name: (value: string) => {
          if (value.length < 3) return 'Name must be at least 3 characters';
          return undefined;
        },
      };

      const { result } = renderHook(() =>
        useFormReducer({ name: 'Jo' }, validators)
      );

      act(() => {
        result.current.validateField('name');
      });

      expect(result.current.errors.name).toBe('Name must be at least 3 characters');
      expect(result.current.isValid).toBe(false);
    });

    it('should handle multiple validators', () => {
      const validators = {
        email: (value: string) => {
          if (!value.includes('@')) return 'Invalid email';
          return undefined;
        },
        name: (value: string) => {
          if (value.length < 2) return 'Name too short';
          return undefined;
        },
      };

      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' }, validators)
      );

      act(() => {
        result.current.setFieldValue('name', 'J');
        result.current.setFieldValue('email', 'invalid');
      });

      expect(result.current.errors.name).toBe('Name too short');
      expect(result.current.errors.email).toBe('Invalid email');
      expect(result.current.isValid).toBe(false);
    });
  });

  describe('Field Errors', () => {
    it('should set field error', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setFieldError('name', 'Name is required');
      });

      expect(result.current.errors.name).toBe('Name is required');
      expect(result.current.isValid).toBe(false);
    });

    it('should clear field error', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setFieldError('name', 'Name is required');
      });

      expect(result.current.errors.name).toBe('Name is required');

      act(() => {
        result.current.clearFieldError('name');
      });

      expect(result.current.errors.name).toBeUndefined();
      expect(result.current.isValid).toBe(true);
    });

    it('should update isValid when errors are cleared', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setFieldError('name', 'Error 1');
        result.current.setFieldError('email', 'Error 2');
      });

      expect(result.current.isValid).toBe(false);

      act(() => {
        result.current.clearFieldError('name');
      });

      expect(result.current.isValid).toBe(false); // Still has email error

      act(() => {
        result.current.clearFieldError('email');
      });

      expect(result.current.isValid).toBe(true);
    });
  });

  describe('Field Touched State', () => {
    it('should mark field as touched', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setFieldTouched('name');
      });

      expect(result.current.touched.name).toBe(true);
      expect(result.current.touched.email).toBeUndefined();
    });

    it('should mark multiple fields as touched', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setFieldTouched('name');
        result.current.setFieldTouched('email');
      });

      expect(result.current.touched.name).toBe(true);
      expect(result.current.touched.email).toBe(true);
    });
  });

  describe('Form Operations', () => {
    it('should set multiple errors at once', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setErrors({
          name: 'Name is required',
          email: 'Email is required',
        });
      });

      expect(result.current.errors.name).toBe('Name is required');
      expect(result.current.errors.email).toBe('Email is required');
      expect(result.current.isValid).toBe(false);
    });

    it('should clear all errors', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setErrors({
          name: 'Error 1',
          email: 'Error 2',
        });
      });

      expect(result.current.isValid).toBe(false);

      act(() => {
        result.current.clearErrors();
      });

      expect(result.current.errors).toEqual({});
      expect(result.current.isValid).toBe(true);
    });

    it('should set submitting state', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setSubmitting(true);
      });

      expect(result.current.isSubmitting).toBe(true);

      act(() => {
        result.current.setSubmitting(false);
      });

      expect(result.current.isSubmitting).toBe(false);
    });

    it('should set multiple values at once', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '', age: 0 })
      );

      act(() => {
        result.current.setValues({
          name: 'John',
          email: 'john@example.com',
        });
      });

      expect(result.current.values.name).toBe('John');
      expect(result.current.values.email).toBe('john@example.com');
      expect(result.current.values.age).toBe(0); // Unchanged
      expect(result.current.isDirty).toBe(true);
    });
  });

  describe('Form Reset', () => {
    it('should reset form to initial values', () => {
      const initialValues = { name: '', email: '' };
      const { result } = renderHook(() => useFormReducer(initialValues));

      // Make changes
      act(() => {
        result.current.setFieldValue('name', 'John');
        result.current.setFieldError('email', 'Error');
      });

      expect(result.current.isDirty).toBe(true);
      expect(result.current.isValid).toBe(false);

      // Reset - when called without arguments, it resets to current values
      // To reset to initial values, we need to pass them explicitly
      act(() => {
        result.current.resetForm(initialValues);
      });

      expect(result.current.values).toEqual(initialValues);
      expect(result.current.errors).toEqual({});
      expect(result.current.touched).toEqual({});
      expect(result.current.isDirty).toBe(false);
      expect(result.current.isValid).toBe(true);
      expect(result.current.isSubmitting).toBe(false);
    });

    it('should reset form to new values', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      act(() => {
        result.current.setFieldValue('name', 'John');
      });

      act(() => {
        result.current.resetForm({ name: 'Jane', email: 'jane@example.com' });
      });

      expect(result.current.values).toEqual({
        name: 'Jane',
        email: 'jane@example.com',
      });
      expect(result.current.isDirty).toBe(false);
    });
  });

  describe('Form Validation', () => {
    it('should validate all fields and return true when valid', () => {
      const validators = {
        name: (value: string) => {
          if (value.length < 2) return 'Name too short';
          return undefined;
        },
        email: (value: string) => {
          if (!value.includes('@')) return 'Invalid email';
          return undefined;
        },
      };

      const { result } = renderHook(() =>
        useFormReducer({ name: 'John', email: 'john@example.com' }, validators)
      );

      let isValid: boolean | undefined;
      act(() => {
        isValid = result.current.validateForm();
      });

      expect(isValid).toBe(true);
      expect(result.current.errors).toEqual({});
      expect(result.current.isValid).toBe(true);
    });

    it('should validate all fields and return false when invalid', () => {
      const validators = {
        name: (value: string) => {
          if (value.length < 2) return 'Name too short';
          return undefined;
        },
        email: (value: string) => {
          if (!value.includes('@')) return 'Invalid email';
          return undefined;
        },
      };

      const { result } = renderHook(() =>
        useFormReducer({ name: 'J', email: 'invalid' }, validators)
      );

      let isValid: boolean | undefined;
      act(() => {
        isValid = result.current.validateForm();
      });

      expect(isValid).toBe(false);
      expect(result.current.errors.name).toBe('Name too short');
      expect(result.current.errors.email).toBe('Invalid email');
      expect(result.current.isValid).toBe(false);
    });

    it('should return true when no validators provided', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      let isValid: boolean | undefined;
      act(() => {
        isValid = result.current.validateForm();
      });

      expect(isValid).toBe(true);
    });
  });

  describe('getFieldProps', () => {
    it('should return field props with value and handlers', () => {
      const validators = {
        name: (value: string) => {
          if (value.length < 2) return 'Name too short';
          return undefined;
        },
      };

      const { result } = renderHook(() =>
        useFormReducer({ name: 'John', email: '' }, validators)
      );

      const fieldProps = result.current.getFieldProps('name');

      expect(fieldProps.value).toBe('John');
      expect(typeof fieldProps.onChange).toBe('function');
      expect(typeof fieldProps.onBlur).toBe('function');
      expect(fieldProps.error).toBeUndefined(); // Not touched yet
    });

    it('should show error when field is touched', () => {
      const validators = {
        name: (value: string) => {
          if (value.length < 2) return 'Name too short';
          return undefined;
        },
      };

      const { result } = renderHook(() =>
        useFormReducer({ name: 'J', email: '' }, validators)
      );

      act(() => {
        result.current.setFieldTouched('name');
        result.current.validateField('name');
      });

      const fieldProps = result.current.getFieldProps('name');

      expect(fieldProps.error).toBe('Name too short');
    });

    it('should update value when onChange is called', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: '', email: '' })
      );

      const fieldProps = result.current.getFieldProps('name');

      act(() => {
        fieldProps.onChange('John');
      });

      expect(result.current.values.name).toBe('John');
      expect(result.current.isDirty).toBe(true);
    });

    it('should validate and mark as touched when onBlur is called', () => {
      const validators = {
        name: (value: string) => {
          if (value.length < 2) return 'Name too short';
          return undefined;
        },
      };

      const { result } = renderHook(() =>
        useFormReducer({ name: 'J', email: '' }, validators)
      );

      const fieldProps = result.current.getFieldProps('name');

      act(() => {
        fieldProps.onBlur();
      });

      expect(result.current.touched.name).toBe(true);
      expect(result.current.errors.name).toBe('Name too short');
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty string values', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: 'John', email: 'john@example.com' })
      );

      act(() => {
        result.current.setFieldValue('name', '');
      });

      expect(result.current.values.name).toBe('');
      expect(result.current.isDirty).toBe(true);
    });

    it('should handle null and undefined values', () => {
      const { result } = renderHook(() =>
        useFormReducer({ name: 'John', age: 30 } as { name: string; age: number | null })
      );

      act(() => {
        result.current.setFieldValue('age', null);
      });

      expect(result.current.values.age).toBeNull();
    });

    it('should handle numeric values', () => {
      const { result } = renderHook(() =>
        useFormReducer({ age: 0, count: 0 })
      );

      act(() => {
        result.current.setFieldValue('age', 25);
        result.current.setFieldValue('count', 100);
      });

      expect(result.current.values.age).toBe(25);
      expect(result.current.values.count).toBe(100);
    });

    it('should handle boolean values', () => {
      const { result } = renderHook(() =>
        useFormReducer({ active: false, enabled: false })
      );

      act(() => {
        result.current.setFieldValue('active', true);
      });

      expect(result.current.values.active).toBe(true);
      expect(result.current.values.enabled).toBe(false);
    });
  });
});

