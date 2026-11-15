// Push notification service for Drovie
// Handles subscription management, permission requests, and notification display
import { appUrl, BASE_PATH, toAppUrl } from '../../../shared/utils/basePath';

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

/** Scope of service workers registered before the move to /drovie/ (PLX-275). */
const LEGACY_SCOPE = '/plex/';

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

      // Carry a push subscription over from the app's old address, if any
      await this.migrateLegacyRegistration();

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
      this.swRegistration = await navigator.serviceWorker.register(appUrl('sw.js'), {
        scope: BASE_PATH
      });
      
      
      // Wait for service worker to be ready
      await navigator.serviceWorker.ready;
      
    } catch (error) {
      console.error('❌ Service worker registration failed:', error);
      throw error;
    }
  }

  /**
   * Move push from a service worker left at the legacy `/plex/` scope.
   *
   * Production moved from /plex/ to /drovie/ (PLX-275). Push subscriptions
   * belong to a service worker registration, so a browser that enabled push
   * under /plex/ still holds that subscription there and the new /drovie/
   * worker starts without one. Both are on the same origin, so notification
   * permission carries over: subscribe the new worker without a prompt, save
   * it, and only then drop the old subscription and registration, so nobody is
   * left with no subscription or with two. Without a granted permission, or if
   * saving the new one fails, the old registration is left alone and keeps
   * delivering through the /plex redirect.
   */
  private async migrateLegacyRegistration(): Promise<void> {
    if (BASE_PATH === LEGACY_SCOPE) return;

    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      const legacy = registrations.find(r => new URL(r.scope).pathname === LEGACY_SCOPE);
      if (!legacy) return;

      const legacySubscription = await legacy.pushManager.getSubscription();
      if (legacySubscription) {
        const permission = typeof Notification === 'undefined' ? 'default' : Notification.permission;
        if (!this.subscription) {
          if (permission !== 'granted' || !this.vapidPublicKey) return;
          const moved = await this.subscribe();
          if (!moved) return;
        }
        await legacySubscription.unsubscribe().catch(() => false);
        await this.removeSubscriptionFromBackend(legacySubscription.endpoint);
      }

      await legacy.unregister();
    } catch (error) {
      console.error('❌ Failed to migrate the legacy push registration:', error);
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
  private async removeSubscriptionFromBackend(
    endpoint: string | undefined = this.subscription?.endpoint
  ): Promise<void> {
    if (!endpoint) return;

    try {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ endpoint })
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
        icon: payload.icon || appUrl('static/images/icons/plex-request-icon.png'),
        badge: payload.badge || appUrl('static/images/icons/plex-request-icon.png'),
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
    return toAppUrl(url);
  }
}

// Export singleton instance
export default new PushNotificationService();