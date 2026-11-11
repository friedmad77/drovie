// React hook for managing push notifications

import { useState, useEffect, useCallback } from 'react';
import pushNotificationService, { PushNotificationPayload } from '../services/pushNotificationService';

export interface PushNotificationState {
  supported: boolean;
  permission: NotificationPermission;
  subscribed: boolean;
  loading: boolean;
  error: string | null;
}

export function usePushNotifications() {
  const [state, setState] = useState<PushNotificationState>({
    supported: false,
    permission: 'default',
    subscribed: false,
    loading: true,
    error: null
  });

  // Initialize push notification service
  useEffect(() => {
    const initialize = async () => {
      try {
        setState(prev => ({ ...prev, loading: true, error: null }));
        
        await pushNotificationService.initialize();
        
        // Get initial status
        const status = pushNotificationService.getSubscriptionStatus();
        setState({
          supported: status.supported,
          permission: status.permission,
          subscribed: status.subscribed,
          loading: false,
          error: null
        });
        
        // Double-check status after a brief delay to ensure initialization is complete
        setTimeout(() => {
          const finalStatus = pushNotificationService.getSubscriptionStatus();
          setState(prev => ({
            ...prev,
            subscribed: finalStatus.subscribed,
            permission: finalStatus.permission
          }));
        }, 500);
        
      } catch (error) {
        setState(prev => ({
          ...prev,
          loading: false,
          error: error instanceof Error ? error.message : 'Failed to initialize push notifications'
        }));
      }
    };

    initialize();
  }, []);

  // Subscribe to push notifications
  const subscribe = useCallback(async (): Promise<boolean> => {
    try {
      setState(prev => ({ ...prev, loading: true, error: null }));
      
      const success = await pushNotificationService.subscribe();
      
      if (success) {
        const status = pushNotificationService.getSubscriptionStatus();
        setState(prev => ({
          ...prev,
          permission: status.permission,
          subscribed: status.subscribed,
          loading: false
        }));
        return true;
      } else {
        setState(prev => ({
          ...prev,
          loading: false,
          error: 'Failed to subscribe to push notifications'
        }));
        return false;
      }
    } catch (error) {
      setState(prev => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Failed to subscribe'
      }));
      return false;
    }
  }, []);

  // Unsubscribe from push notifications
  const unsubscribe = useCallback(async (): Promise<boolean> => {
    try {
      setState(prev => ({ ...prev, loading: true, error: null }));
      
      const success = await pushNotificationService.unsubscribe();
      
      if (success) {
        setState(prev => ({
          ...prev,
          subscribed: false,
          loading: false
        }));
        return true;
      } else {
        setState(prev => ({
          ...prev,
          loading: false,
          error: 'Failed to unsubscribe from push notifications'
        }));
        return false;
      }
    } catch (error) {
      setState(prev => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Failed to unsubscribe'
      }));
      return false;
    }
  }, []);

  // Send test notification
  const sendTestNotification = useCallback(async (): Promise<boolean> => {
    try {
      setState(prev => ({ ...prev, loading: true, error: null }));
      
      const success = await pushNotificationService.sendTestNotification();
      
      setState(prev => ({ ...prev, loading: false }));
      
      if (!success) {
        setState(prev => ({
          ...prev,
          error: 'Failed to send test notification'
        }));
      }
      
      return success;
    } catch (error) {
      setState(prev => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Failed to send test notification'
      }));
      return false;
    }
  }, []);

  // Show local notification (for testing)
  const showLocalNotification = useCallback(async (payload: PushNotificationPayload): Promise<void> => {
    try {
      await pushNotificationService.showLocalNotification(payload);
    } catch (error) {
      console.error('Failed to show local notification:', error);
    }
  }, []);

  // Request permission manually
  const requestPermission = useCallback(async (): Promise<boolean> => {
    try {
      setState(prev => ({ ...prev, loading: true, error: null }));
      
      const granted = await pushNotificationService.requestPermission();
      
      let permission: NotificationPermission = 'denied';
      try {
        if (typeof Notification !== 'undefined' && 'permission' in Notification) {
          permission = Notification.permission;
        }
      } catch (error) {
        console.warn('Failed to access Notification.permission in hook:', error);
        permission = 'denied';
      }
      
      setState(prev => ({
        ...prev,
        permission,
        loading: false
      }));
      
      return granted;
    } catch (error) {
      setState(prev => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Failed to request permission'
      }));
      return false;
    }
  }, []);

  // Refresh subscription (useful when VAPID keys change)
  const refreshSubscription = useCallback(async (): Promise<boolean> => {
    try {
      setState(prev => ({ ...prev, loading: true, error: null }));
      
      const success = await pushNotificationService.refreshSubscription();
      
      if (success) {
        const status = pushNotificationService.getSubscriptionStatus();
        setState({
          supported: status.supported,
          permission: status.permission,
          subscribed: status.subscribed,
          loading: false,
          error: null
        });
        return true;
      } else {
        setState(prev => ({
          ...prev,
          loading: false,
          error: 'Failed to refresh subscription'
        }));
        return false;
      }
    } catch (error) {
      setState(prev => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Failed to refresh subscription'
      }));
      return false;
    }
  }, []);

  // Clear error
  const clearError = useCallback(() => {
    setState(prev => ({ ...prev, error: null }));
  }, []);

  const computedValues = {
    canSubscribe: state.supported && state.permission === 'granted' && !state.subscribed,
    needsPermission: state.supported && state.permission === 'default',
    permissionDenied: state.permission === 'denied'
  };

  // Debug logging for computed values
  let debugNotificationPermission = 'undefined';
  let debugNotificationSupported = false;
  
  try {
    debugNotificationSupported = typeof Notification !== 'undefined';
    if (debugNotificationSupported && 'permission' in Notification) {
      debugNotificationPermission = Notification.permission;
    }
  } catch (error) {
    console.warn('Debug: Failed to access Notification API:', error);
  }
  
  console.log('🔍 Hook computed values:', {
    state,
    computed: computedValues,
    notificationPermission: debugNotificationPermission,
    notificationSupported: debugNotificationSupported,
    userAgent: navigator.userAgent,
    isSecureContext: window.isSecureContext,
    serviceWorkerSupported: 'serviceWorker' in navigator,
    pushManagerSupported: 'PushManager' in window
  });

  return {
    // State
    ...state,
    
    // Actions
    subscribe,
    unsubscribe,
    refreshSubscription,
    sendTestNotification,
    showLocalNotification,
    requestPermission,
    clearError,
    
    // Computed values
    ...computedValues
  };
}