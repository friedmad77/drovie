// Push Notification Service for Plex Request App
// Handles subscription management, permission requests, and notification display

export interface PushSubscriptionData {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  userId?: string;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  url?: string;
  requestId?: number;
  type: 'request_acknowledgment' | 'admin_new_request' | 'movie_available' | 'torrent_available';
  requireInteraction?: boolean;
  vibrate?: number[];
  silent?: boolean;
}

const APP_BASE_PATH = '/plex';

class PushNotificationService {
  private vapidPublicKey: string | null = null;
  private swRegistration: ServiceWorkerRegistration | null = null;
  private subscription: PushSubscription | null = null;

  /**
   * Initialize the push notification service
   */
  async initialize(): Promise<void> {
    try {
      // Check if service workers are supported
      if (!('serviceWorker' in navigator)) {
        console.log('Service workers not supported');
        return;
      }

      // Check if push notifications are supported
      if (!('PushManager' in window)) {
        console.log('Push notifications not supported');
        return;
      }

      // Register service worker
      await this.registerServiceWorker();
      
      // Get VAPID public key from backend
      await this.getVapidPublicKey();
      
      // Check if already subscribed
      await this.checkExistingSubscription();
      
    } catch (error) {
      console.error('❌ Failed to initialize push notification service:', error);
    }
  }

  /**
   * Register the service worker
   */
  private async registerServiceWorker(): Promise<void> {
    try {
      // Service worker should be at the root level but with the correct scope
      this.swRegistration = await navigator.serviceWorker.register('/plex/sw.js', {
        scope: '/plex/'
      });
      
      
      // Wait for service worker to be ready
      await navigator.serviceWorker.ready;
      
    } catch (error) {
      console.error('❌ Service worker registration failed:', error);
      throw error;
    }
  }

  /**
   * Get VAPID public key from backend
   */
  private async getVapidPublicKey(): Promise<void> {
    try {
      const response = await fetch('/api/push/vapid-public-key');
      if (response.ok) {
        const data = await response.json();
        this.vapidPublicKey = data.publicKey;
      } else {
        console.warn('⚠️ Failed to get VAPID public key, push notifications may not work');
      }
    } catch (error) {
      console.error('❌ Failed to get VAPID public key:', error);
    }
  }

  /**
   * Check if there's an existing push subscription
   */
  private async checkExistingSubscription(): Promise<void> {
    if (!this.swRegistration) return;
    
    try {
      this.subscription = await this.swRegistration.pushManager.getSubscription();
      if (this.subscription) {
        localStorage.setItem('push_notifications_enabled', 'true');
        // Optionally sync with backend
        await this.syncSubscriptionWithBackend();
      } else {
        // No subscription found, clear localStorage
        localStorage.removeItem('push_notifications_enabled');
      }
    } catch (error) {
      console.error('❌ Failed to check existing subscription:', error);
    }
  }

  /**
   * Force refresh the subscription (useful when VAPID keys change)
   */
  async refreshSubscription(): Promise<boolean> {
    try {
      
      // First unsubscribe if we have an existing subscription
      if (this.subscription) {
        await this.subscription.unsubscribe();
        await this.removeSubscriptionFromBackend();
        this.subscription = null;
      }
      
      // Clear any existing subscriptions from the service worker
      if (this.swRegistration) {
        const existingSubscription = await this.swRegistration.pushManager.getSubscription();
        if (existingSubscription) {
          await existingSubscription.unsubscribe();
        }
      }
      
      // Clear local storage flag
      localStorage.removeItem('push_notifications_enabled');
      
      // Now create a fresh subscription
      return await this.subscribe();
      
    } catch (error) {
      console.error('❌ Failed to refresh subscription:', error);
      return false;
    }
  }

  /**
   * Request notification permission from user
   */
  async requestPermission(): Promise<boolean> {
    try {
      if (!('Notification' in window) || typeof Notification === 'undefined') {
        console.log('This browser does not support notifications');
        return false;
      }

      let permission = Notification.permission;
      
      if (permission === 'default') {
        permission = await Notification.requestPermission();
      }
      
      return permission === 'granted';
    } catch (error) {
      console.error('❌ Failed to request notification permission:', error);
      return false;
    }
  }

  /**
   * Subscribe to push notifications
   */
  async subscribe(): Promise<boolean> {
    try {
      if (!this.swRegistration || !this.vapidPublicKey) {
        console.error('❌ Service worker or VAPID key not available');
        return false;
      }

      // Request permission first
      const hasPermission = await this.requestPermission();
      if (!hasPermission) {
        console.log('❌ Notification permission denied');
        return false;
      }

      // Create push subscription
      this.subscription = await this.swRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.urlBase64ToUint8Array(this.vapidPublicKey) as BufferSource
      });

      
      // Send subscription to backend
      const success = await this.sendSubscriptionToBackend();
      
      if (success) {
        localStorage.setItem('push_notifications_enabled', 'true');
        return true;
      } else {
        console.error('❌ Failed to save push subscription to backend');
        return false;
      }
      
    } catch (error) {
      console.error('❌ Failed to subscribe to push notifications:', error);
      return false;
    }
  }

  /**
   * Unsubscribe from push notifications
   */
  async unsubscribe(): Promise<boolean> {
    try {
      if (!this.subscription) {
        return true;
      }

      // Unsubscribe from push manager
      const success = await this.subscription.unsubscribe();
      
      if (success) {
        // Remove from backend
        await this.removeSubscriptionFromBackend();
        
        this.subscription = null;
        localStorage.removeItem('push_notifications_enabled');
        
        return true;
      } else {
        console.error('❌ Failed to unsubscribe');
        return false;
      }
      
    } catch (error) {
      console.error('❌ Failed to unsubscribe from push notifications:', error);
      return false;
    }
  }

  /**
   * Check if push notifications are supported and enabled
   */
  isSupported(): boolean {
    return (
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    );
  }

  /**
   * Check if user is currently subscribed
   */
  isSubscribed(): boolean {
    // Check if Notification API is available
    if (typeof Notification === 'undefined') {
      return false;
    }

    // During initialization, also check if permission is granted and we might have a subscription
    if (Notification.permission === 'granted') {
      // If we have a subscription object, definitely subscribed
      if (this.subscription) {
        return true;
      }
      
      // If permission is granted but we don't have subscription object yet,
      // check localStorage as a fallback during initialization
      const wasSubscribed = localStorage.getItem('push_notifications_enabled') === 'true';
      return wasSubscribed;
    }
    
    return false;
  }

  /**
   * Get current subscription status
   */
  getSubscriptionStatus(): {
    supported: boolean;
    permission: NotificationPermission;
    subscribed: boolean;
  } {
    let permission: NotificationPermission = 'denied';
    
    try {
      if (typeof Notification !== 'undefined' && 'permission' in Notification) {
        permission = Notification.permission;
      }
    } catch (error) {
      console.warn('Failed to access Notification.permission:', error);
      permission = 'denied';
    }
    
    const status = {
      supported: this.isSupported(),
      permission,
      subscribed: this.isSubscribed()
    };
    
    // Debug logging to help troubleshoot permission issues
    // Push notification status debug: { ...status, hasSubscriptionObject, localStorageEnabled, serviceWorkerReady, vapidKeyLoaded }
    
    return status;
  }

  /**
   * Send subscription data to backend
   */
  private async sendSubscriptionToBackend(): Promise<boolean> {
    if (!this.subscription) return false;

    try {
      // Get encryption keys with null checking
      const p256dhKey = this.subscription.getKey('p256dh');
      const authKey = this.subscription.getKey('auth');

      if (!p256dhKey || !authKey) {
        console.error('❌ Push subscription keys are missing');
        return false;
      }

      const subscriptionData: PushSubscriptionData = {
        endpoint: this.subscription.endpoint,
        keys: {
          p256dh: this.arrayBufferToBase64(p256dhKey),
          auth: this.arrayBufferToBase64(authKey)
        },
        userAgent: navigator.userAgent
      };

      const token = localStorage.getItem('authToken');
      const response = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(subscriptionData)
      });

      // Handle 403 errors gracefully during sync (likely expired token)
      if (response.status === 403) {
        return false;
      }

      return response.ok;
    } catch (error) {
      console.error('❌ Failed to send subscription to backend:', error);
      return false;
    }
  }

  /**
   * Sync existing subscription with backend
   */
  private async syncSubscriptionWithBackend(): Promise<void> {
    if (!this.subscription) return;
    
    try {
      await this.sendSubscriptionToBackend();
    } catch (error) {
      console.error('❌ Failed to sync subscription with backend:', error);
    }
  }

  /**
   * Remove subscription from backend
   */
  private async removeSubscriptionFromBackend(): Promise<void> {
    if (!this.subscription) return;
    
    try {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          endpoint: this.subscription.endpoint
        })
      });
    } catch (error) {
      console.error('❌ Failed to remove subscription from backend:', error);
    }
  }

  /**
   * Test push notification
   */
  async sendTestNotification(): Promise<boolean> {
    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch('/api/push/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        }
      });

      if (response.ok) {
        return true;
      } else {
        console.error('❌ Failed to send test notification');
        return false;
      }
    } catch (error) {
      console.error('❌ Failed to send test notification:', error);
      return false;
    }
  }

  /**
   * Show local notification (fallback for testing)
   */
  async showLocalNotification(payload: PushNotificationPayload): Promise<void> {
    if (typeof Notification === 'undefined') {
      console.log('❌ Notification API not supported');
      return;
    }

    if (Notification.permission !== 'granted') {
      console.log('❌ Notification permission not granted');
      return;
    }

    try {
      const normalizedUrl = this.normalizeNotificationUrl(payload.url);
      const notification = new Notification(payload.title, {
        body: payload.body,
        icon: payload.icon || '/plex/static/images/icons/plex-request-icon.png',
        badge: payload.badge || '/plex/static/images/icons/plex-request-icon.png',
        tag: payload.tag || 'plex-request',
        requireInteraction: payload.requireInteraction || false,
        silent: payload.silent || false,
        data: {
          url: normalizedUrl,
          requestId: payload.requestId,
          type: payload.type
        }
      });

      notification.onclick = (event) => {
        event.preventDefault();
        notification.close();
        
        window.focus();
        window.location.href = normalizedUrl;
      };

    } catch (error) {
      console.error('❌ Failed to show local notification:', error);
    }
  }

  /**
   * Convert VAPID key from base64 to Uint8Array
   */
  private urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding)
      .replace(/-/g, '+')
      .replace(/_/g, '/');

    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);

    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  /**
   * Convert ArrayBuffer to base64
   */
  private arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
  }

  private normalizeNotificationUrl(url?: string): string {
    const baseRoot = `${APP_BASE_PATH}/`;

    if (!url || typeof url !== 'string') {
      return baseRoot;
    }

    const trimmed = url.trim();
    if (!trimmed) {
      return baseRoot;
    }

    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }

    if (trimmed.startsWith(APP_BASE_PATH)) {
      const nextChar = trimmed.charAt(APP_BASE_PATH.length);
      if (!nextChar || nextChar === '/' || nextChar === '?' || nextChar === '#') {
        return trimmed === APP_BASE_PATH ? baseRoot : trimmed;
      }
    }

    if (trimmed.startsWith('/')) {
      return `${APP_BASE_PATH}${trimmed}`;
    }

    if (trimmed.startsWith('plex/')) {
      return `/${trimmed}`;
    }

    return `${APP_BASE_PATH}/${trimmed}`;
  }
}

// Export singleton instance
export default new PushNotificationService();