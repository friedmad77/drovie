import express from 'express';
import { refreshTokenService } from '../services/refreshTokenService';
import { authService } from '../services/authService';
import { usesAppleApp } from '../services/appleAppUsage';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('DeviceAuth');
const router = express.Router();

/**
 * Whether the signed-in account uses the iPhone or Apple TV app, so the web
 * app can stop showing its "get the app" banner (PLX-364).
 */
router.get('/apple-app', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  const decoded = token ? authService.verifyJwtToken(token) : null;
  if (!decoded) {
    return res.status(401).json({ error: token ? 'Invalid token' : 'No token provided' });
  }
  res.set('Cache-Control', 'no-store');
  res.json({ usesAppleApp: await usesAppleApp(decoded.userId) });
});

/**
 * Get user's registered devices
 */
router.get('/devices', async (req, res) => {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const decoded = authService.verifyJwtToken(token);
    if (!decoded) {
      return res.status(401).json({ error: 'Invalid token' });
    }
    const devices = await refreshTokenService.getUserDevices(decoded.userId);

    // TODO: Mark current device by comparing device_id
    const devicesWithCurrent = devices.map(device => ({
      ...device,
      isCurrent: false // TODO: We'd need to store device_id in the response to match properly
    }));

    res.json({ devices: devicesWithCurrent });
  } catch (error) {
    logger.error('Get devices error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * Revoke a specific device
 */
router.delete('/devices/:deviceId', async (req, res) => {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const decoded = authService.verifyJwtToken(token);
    if (!decoded) {
      return res.status(401).json({ error: 'Invalid token' });
    }
    const { deviceId } = req.params;
    // getUserDevices() returns the numeric row id as the device identifier, so
    // revoke by id (scoped to the user) rather than the device_id hash — the old
    // code matched device_id and silently no-op'd while reporting success (F-7).
    const id = parseInt(deviceId, 10);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid device id' });
    }

    const revoked = await refreshTokenService.revokeTokenById(decoded.userId, id, 'manual_revoke');
    if (!revoked) {
      return res.status(404).json({ error: 'Device not found' });
    }

    res.json({ message: 'Device revoked successfully' });
  } catch (error) {
    logger.error('Revoke device error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as deviceAuthRouter };
