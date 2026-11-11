// Hook for managing user's push notification devices

import { useState, useEffect, useCallback } from 'react';

export interface UserDevice {
  id: string;
  endpoint: string;
  deviceName: string;
  platform: string;
  userAgent: string;
  createdAt: string;
  lastUsed: string;
  isCurrentDevice: boolean;
}

export function useUserDevices() {
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load user's devices
  const loadDevices = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      
      const authToken = localStorage.getItem('authToken');
      const response = await fetch('/api/push/subscriptions', {
        headers: {
          'Authorization': `Bearer ${authToken}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to load devices');
      }

      const data = await response.json();
      setDevices(data.subscriptions || []);
    } catch (error) {
      console.error('Failed to load devices:', error);
      setError(error instanceof Error ? error.message : 'Failed to load devices');
    } finally {
      setLoading(false);
    }
  }, []);

  // Remove a device
  const removeDevice = useCallback(async (deviceId: string): Promise<boolean> => {
    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(`/api/push/subscriptions/${deviceId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${authToken}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to remove device');
      }

      // Reload devices after removal
      await loadDevices();
      return true;
    } catch (error) {
      console.error('Failed to remove device:', error);
      setError(error instanceof Error ? error.message : 'Failed to remove device');
      return false;
    }
  }, [loadDevices]);

  // Send test notification to a device
  const testDevice = useCallback(async (deviceId: string): Promise<boolean> => {
    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(`/api/push/subscriptions/${deviceId}/test`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${authToken}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to send test notification');
      }

      return true;
    } catch (error) {
      console.error('Failed to send test notification:', error);
      setError(error instanceof Error ? error.message : 'Failed to send test notification');
      return false;
    }
  }, []);

  // Clear error
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // Load devices on mount
  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  return {
    devices,
    loading,
    error,
    loadDevices,
    removeDevice,
    testDevice,
    clearError
  };
}