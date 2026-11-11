import express from 'express';
import { refreshTokenService } from '../services/refreshTokenService';

/**
 * Helper function to extract device info from request
 */
export function getDeviceInfo(req: express.Request): {
  deviceId: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string
} {
  const userAgent = req.get('User-Agent') || 'Unknown';
  const ipAddress = (req.ip || req.connection.remoteAddress || '127.0.0.1').replace('::ffff:', '');

  const deviceId = refreshTokenService.generateDeviceId(userAgent, ipAddress);
  const deviceName = extractDeviceName(userAgent);

  return { deviceId, deviceName, userAgent, ipAddress };
}

/**
 * Helper function to extract device name from user agent
 */
export function extractDeviceName(userAgent: string): string {
  try {
    if (userAgent.includes('Chrome')) {
      if (userAgent.includes('Windows')) return 'Chrome on Windows';
      if (userAgent.includes('Mac')) return 'Chrome on Mac';
      if (userAgent.includes('Linux')) return 'Chrome on Linux';
      return 'Chrome Browser';
    }
    if (userAgent.includes('Firefox')) {
      if (userAgent.includes('Windows')) return 'Firefox on Windows';
      if (userAgent.includes('Mac')) return 'Firefox on Mac';
      return 'Firefox Browser';
    }
    if (userAgent.includes('Safari') && !userAgent.includes('Chrome')) {
      return 'Safari Browser';
    }
    if (userAgent.includes('Edge')) {
      return 'Edge Browser';
    }
    return 'Unknown Device';
  } catch {
    return 'Unknown Device';
  }
}