import { Response } from 'express';
import { logStreamError } from '../utils/clientDisconnect';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('SSE');

interface SSEClient {
  id: string;
  res: Response;
  userId?: number;
  connectedAt: Date;
}

/**
 * SSE Manager - Singleton service for managing Server-Sent Events connections
 *
 * Handles:
 * - Client connection lifecycle (connect, disconnect, cleanup)
 * - Broadcasting events to all or specific clients
 * - Connection statistics and monitoring
 *
 * Usage:
 *   import { sseManager } from './sseManager';
 *   sseManager.addClient(clientId, res, userId);
 *   sseManager.broadcast('event-name', { data });
 */
class SSEManager {
  private static instance: SSEManager;
  private clients: Map<string, SSEClient> = new Map();

  private constructor() {
    logger.info('SSEManager initialized');
  }

  /**
   * Get singleton instance
   */
  public static getInstance(): SSEManager {
    if (!SSEManager.instance) {
      SSEManager.instance = new SSEManager();
    }
    return SSEManager.instance;
  }

  /**
   * Add a new SSE client connection
   */
  public addClient(id: string, res: Response, userId?: number): void {
    // Set up SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering

    // Store client
    this.clients.set(id, { id, res, userId, connectedAt: new Date() });
    logger.info(`SSE client connected: ${id} (user: ${userId || 'anonymous'}, total clients: ${this.clients.size})`);

    // Send initial connection message
    this.sendToClient(id, 'connected', {
      clientId: id,
      timestamp: Date.now()
    });

    // Handle client disconnect
    res.on('close', () => {
      this.removeClient(id);
    });
  }

  /**
   * Remove a disconnected client.
   *
   * Idempotent by design: a single disconnect reaches this from up to three
   * places — `res.on('close')` registered above, and the route's own
   * `req.on('close')` and `req.on('error')` handlers. The `if (client)` guard is
   * what keeps that one delete and one log line, not three.
   */
  public removeClient(id: string): void {
    const client = this.clients.get(id);
    if (client) {
      this.clients.delete(id);
      logger.info(`SSE client disconnected: ${id} (remaining clients: ${this.clients.size})`);
    }
  }

  /**
   * Send event to specific client
   */
  public sendToClient(clientId: string, event: string, data: unknown): void {
    const client = this.clients.get(clientId);
    if (client && !client.res.writableEnded && !client.res.destroyed) {
      try {
        const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        client.res.write(message);
        logger.debug(`Sent SSE event '${event}' to client ${clientId}`);
      } catch (error) {
        // A write that fails because the peer vanished is a disconnect, not a fault.
        logStreamError(logger, `Failed to send SSE event '${event}' to client ${clientId}`, error);
        this.removeClient(clientId);
      }
    }
  }

  /**
   * Broadcast event to all connected clients
   */
  public broadcast(event: string, data: unknown): void {
    const clientCount = this.clients.size;
    if (clientCount === 0) {
      logger.debug(`No clients connected, skipping broadcast of event '${event}'`);
      return;
    }

    logger.info(`Broadcasting SSE event '${event}' to ${clientCount} client${clientCount === 1 ? '' : 's'}`);

    let successCount = 0;
    let failCount = 0;

    this.clients.forEach((client) => {
      try {
        this.sendToClient(client.id, event, data);
        successCount++;
      } catch (error) {
        logStreamError(logger, `Failed to broadcast to client ${client.id}`, error);
        failCount++;
      }
    });

    if (failCount > 0) {
      logger.warn(`Broadcast complete: ${successCount} successful, ${failCount} failed`);
    } else {
      logger.debug(`Broadcast complete: ${successCount}/${clientCount} clients notified`);
    }
  }

  /**
   * Broadcast event to all clients for a specific user
   */
  public broadcastToUser(userId: number, event: string, data: unknown): void {
    const userClients = Array.from(this.clients.values()).filter(
      (client) => client.userId === userId
    );

    if (userClients.length === 0) {
      logger.debug(`No clients connected for user ${userId}, skipping broadcast of event '${event}'`);
      return;
    }

    logger.info(`Broadcasting SSE event '${event}' to user ${userId} (${userClients.length} client${userClients.length === 1 ? '' : 's'})`);

    userClients.forEach((client) => {
      this.sendToClient(client.id, event, data);
    });
  }

  /**
   * Broadcast event to all admin users
   * Requires a function to check if a user is admin (to avoid circular dependencies)
   */
  public async broadcastToAdmins(event: string, data: unknown, isAdminUser: (userId: number) => Promise<boolean>): Promise<void> {
    const adminClients = Array.from(this.clients.values()).filter(
      (client) => client.userId !== undefined
    );

    if (adminClients.length === 0) {
      logger.debug(`No authenticated clients connected, skipping admin broadcast of event '${event}'`);
      return;
    }

    // Check which clients belong to admin users
    const adminUserIds = new Set<number>();
    for (const client of adminClients) {
      if (client.userId && await isAdminUser(client.userId)) {
        adminUserIds.add(client.userId);
      }
    }

    if (adminUserIds.size === 0) {
      logger.debug(`No admin users connected, skipping broadcast of event '${event}'`);
      return;
    }

    const adminClientsToNotify = adminClients.filter(
      (client) => client.userId && adminUserIds.has(client.userId)
    );

    logger.info(`Broadcasting SSE event '${event}' to ${adminClientsToNotify.length} admin client${adminClientsToNotify.length === 1 ? '' : 's'}`);

    let successCount = 0;
    let failCount = 0;

    adminClientsToNotify.forEach((client) => {
      try {
        this.sendToClient(client.id, event, data);
        successCount++;
      } catch (error) {
        logStreamError(logger, `Failed to send to admin client ${client.id}`, error);
        failCount++;
      }
    });

    if (failCount > 0) {
      logger.warn(`Admin broadcast complete: ${successCount} successful, ${failCount} failed`);
    } else {
      logger.debug(`Admin broadcast complete: ${successCount}/${adminClientsToNotify.length} admin clients notified`);
    }
  }

  /**
   * Send heartbeat to all connected clients (keeps connections alive)
   */
  public sendHeartbeat(): void {
    if (this.clients.size === 0) return;

    this.clients.forEach((client) => {
      if (!client.res.writableEnded && !client.res.destroyed) {
        try {
          // Send comment-only message (keeps connection alive without triggering event handlers)
          client.res.write(': heartbeat\n\n');
        } catch (error) {
          logStreamError(logger, `Failed to send heartbeat to client ${client.id}`, error);
          this.removeClient(client.id);
        }
      }
    });
  }

  /**
   * Get connection statistics
   */
  public getStats() {
    const clients = Array.from(this.clients.values());
    const now = Date.now();

    return {
      totalClients: this.clients.size,
      authenticatedClients: clients.filter(c => c.userId).length,
      anonymousClients: clients.filter(c => !c.userId).length,
      clients: clients.map(c => ({
        id: c.id,
        userId: c.userId,
        connectedAt: c.connectedAt.toISOString(),
        connectedForMs: now - c.connectedAt.getTime(),
        connectedForSeconds: Math.floor((now - c.connectedAt.getTime()) / 1000)
      }))
    };
  }

  /**
   * Get list of connected user IDs
   */
  public getConnectedUserIds(): number[] {
    return Array.from(new Set(
      Array.from(this.clients.values())
        .filter(c => c.userId)
        .map(c => c.userId!)
    ));
  }

  /**
   * Check if a user has any connected clients
   */
  public isUserConnected(userId: number): boolean {
    return Array.from(this.clients.values()).some(c => c.userId === userId);
  }

  /**
   * Disconnect all clients (useful for shutdown)
   */
  public disconnectAll(): void {
    logger.info(`Disconnecting all SSE clients (${this.clients.size} total)`);

    this.clients.forEach((client) => {
      try {
        if (!client.res.writableEnded) {
          client.res.end();
        }
      } catch (error) {
        logStreamError(logger, `Error disconnecting client ${client.id}`, error);
      }
    });

    this.clients.clear();
    logger.info('All SSE clients disconnected');
  }
}

// Export singleton instance
export const sseManager = SSEManager.getInstance();
