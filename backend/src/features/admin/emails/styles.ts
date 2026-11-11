/**
 * Shared styles for React Email templates
 * Plex-inspired theme with orange accents
 *
 * Dark-first approach: All styles default to dark backgrounds for consistency
 * across email clients. Gmail's auto-inversion won't cause issues since we're
 * already dark. This provides a consistent Plex-like experience everywhere.
 */

import { CSSProperties } from 'react';

// Color palette - Dark-first defaults
export const colors = {
  // Dark-mode defaults (consistent across all email clients)
  background: '#0d0d0d',
  cardBackground: '#1a1a1a',
  cardBackgroundLight: '#252525',
  cardBackgroundLighter: '#2d2d2d',
  accent: '#e5a00d',
  accentDark: '#cc8400',
  accentPurple: '#9b59b6',
  accentPurpleDark: '#8e44ad',
  accentGreen: '#2ecc71',
  accentGreenDark: '#27ae60',
  accentRed: '#e74c3c',
  textPrimary: '#ffffff',
  textSecondary: '#cccccc',
  textMuted: '#888888',
  textDim: '#666666',
  textDimmer: '#555555',
  border: '#333333',
  borderLight: '#444444',
};

/**
 * Dark-mode CSS - Now minimal since we use dark defaults everywhere.
 * This is kept for email clients that might try to invert our already-dark theme.
 * The !important rules ensure our dark styling is preserved.
 */
export const darkModeCss = `
/* Dark-first: These styles reinforce our dark defaults */
body.email-body { background-color: #0d0d0d !important; }
.email-card { background-color: #1a1a1a !important; }
.email-card-bg { background-color: #1a1a1a !important; }
.email-content { background-color: #1a1a1a !important; }
.email-text-primary { color: #ffffff !important; }
.email-text-secondary { color: #cccccc !important; }
.email-text-muted { color: #888888 !important; }
`.trim();

// Base styles
export const body: CSSProperties = {
  margin: 0,
  padding: 0,
  backgroundColor: colors.background,
  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
};

export const container: CSSProperties = {
  width: '100%',
  maxWidth: '600px',
  margin: '0 auto',
};

export const card: CSSProperties = {
  backgroundColor: colors.cardBackground,
  overflow: 'hidden',
};

// Hero section styles
export const heroSection: CSSProperties = {
  backgroundSize: 'cover',
  backgroundPosition: 'center top',
  // Fallback background when no image loads
  backgroundColor: '#111827',
  minHeight: '220px',
  position: 'relative' as const,
};

export const heroGradient: CSSProperties = {
  // Gradient fades to the dark card background (#1a1a1a)
  background: 'linear-gradient(180deg, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.2) 40%, rgba(0,0,0,0.5) 70%, rgba(26,26,26,1) 100%)',
  height: '220px',
  // Note: flexbox doesn't work in emails - use table vertical-align instead
};

export const heroTitle: CSSProperties = {
  // Title sits on the hero image/overlay; keep readable in light-mode defaults.
  color: '#ffffff',
  margin: 0,
  fontSize: '32px',
  fontWeight: 700,
  textShadow: '0 2px 4px rgba(0,0,0,0.9), 0 4px 12px rgba(0,0,0,0.7)',
  lineHeight: 1.3,
  textAlign: 'center' as const,
};

export const heroClearLogo: CSSProperties = {
  maxWidth: '280px',
  maxHeight: '120px',
  margin: '0 auto',
  display: 'block',
};

// Content section styles
export const contentSection: CSSProperties = {
  padding: '32px 24px',
  backgroundColor: colors.cardBackground,
};

export const greeting: CSSProperties = {
  color: colors.textPrimary,
  fontSize: '18px',
  margin: '0 0 16px 0',
  fontWeight: 500,
};

export const paragraph: CSSProperties = {
  color: colors.textSecondary,
  fontSize: '15px',
  lineHeight: 1.6,
  margin: '0 0 24px 0',
};

// Info card styles
export const infoCard: CSSProperties = {
  background: 'linear-gradient(135deg, #252525 0%, #1f1f1f 100%)',
  borderRadius: '12px',
  padding: '24px',
  marginBottom: '24px',
  borderLeft: `4px solid ${colors.accent}`,
};

export const infoCardHeader: CSSProperties = {
  color: colors.accent,
  margin: '0 0 12px 0',
  fontSize: '13px',
  fontWeight: 600,
  textTransform: 'uppercase' as const,
  letterSpacing: '1px',
};

export const infoCardText: CSSProperties = {
  color: colors.textSecondary,
  fontSize: '14px',
  lineHeight: 1.7,
  margin: '0 0 16px 0',
};

export const infoCardMeta: CSSProperties = {
  color: colors.textMuted,
  fontSize: '13px',
  margin: '0 0 8px 0',
};

export const infoCardLabel: CSSProperties = {
  color: colors.accent,
  fontWeight: 600,
};

// Secondary card (What's Next, etc.)
export const secondaryCard: CSSProperties = {
  backgroundColor: colors.cardBackgroundLight,
  borderRadius: '12px',
  padding: '20px',
  marginBottom: '24px',
  textAlign: 'center' as const,
};

export const secondaryCardHeader: CSSProperties = {
  color: colors.textMuted,
  fontSize: '13px',
  margin: '0 0 8px 0',
  textTransform: 'uppercase' as const,
  letterSpacing: '1px',
};

export const secondaryCardText: CSSProperties = {
  color: colors.textSecondary,
  fontSize: '14px',
  margin: 0,
  lineHeight: 1.6,
};

// Button styles
export const buttonContainer: CSSProperties = {
  textAlign: 'center' as const,
  marginBottom: '16px',
};

export const primaryButton: CSSProperties = {
  display: 'inline-block',
  background: 'linear-gradient(135deg, #e5a00d 0%, #cc8400 100%)',
  color: '#000000',
  padding: '14px 32px',
  textDecoration: 'none',
  borderRadius: '8px',
  fontWeight: 600,
  fontSize: '14px',
};

export const adminButton: CSSProperties = {
  ...primaryButton,
  background: 'linear-gradient(135deg, #9b59b6 0%, #8e44ad 100%)',
  color: '#ffffff',
};

// Header styles (for admin emails)
export const headerSection: CSSProperties = {
  background: 'linear-gradient(135deg, #e5a00d 0%, #cc8400 100%)',
  padding: '24px',
  textAlign: 'center' as const,
};

export const headerSectionAdmin: CSSProperties = {
  ...headerSection,
  background: 'linear-gradient(135deg, #9b59b6 0%, #8e44ad 100%)',
};

export const headerTitle: CSSProperties = {
  color: '#000000',
  margin: 0,
  fontSize: '24px',
  fontWeight: 600,
};

export const headerTitleAdmin: CSSProperties = {
  ...headerTitle,
  color: '#ffffff',
};

// Requester info card (admin emails)
export const requesterCard: CSSProperties = {
  backgroundColor: colors.cardBackgroundLighter,
  borderRadius: '8px',
  padding: '16px',
  marginBottom: '16px',
};

export const requesterLabel: CSSProperties = {
  color: colors.textMuted,
  margin: '0 0 4px 0',
  fontSize: '12px',
  textTransform: 'uppercase' as const,
  letterSpacing: '0.5px',
};

export const requesterName: CSSProperties = {
  color: colors.textPrimary,
  margin: 0,
  fontSize: '16px',
};

// Media card (simpler version for admin/available emails)
export const mediaCard: CSSProperties = {
  backgroundColor: colors.cardBackgroundLighter,
  borderRadius: '8px',
  padding: '20px',
  marginBottom: '24px',
};

export const mediaTitle: CSSProperties = {
  color: colors.accent,
  margin: '0 0 8px 0',
  fontSize: '22px',
};

export const mediaTitleAdmin: CSSProperties = {
  ...mediaTitle,
  color: colors.accentPurple,
};

export const mediaMeta: CSSProperties = {
  color: colors.textMuted,
  margin: '0 0 12px 0',
  fontSize: '14px',
};

export const mediaOverview: CSSProperties = {
  color: colors.textSecondary,
  fontSize: '14px',
  lineHeight: 1.5,
  margin: 0,
};

export const mediaDetails: CSSProperties = {
  color: colors.textMuted,
  fontSize: '14px',
  margin: '16px 0 0 0',
};

// Footer styles
export const footer: CSSProperties = {
  padding: '24px',
  textAlign: 'center' as const,
  background: 'linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)',
  borderTop: `1px solid ${colors.border}`,
};

export const footerRequestId: CSSProperties = {
  color: colors.textDim,
  fontSize: '12px',
  margin: '0 0 8px 0',
};

export const footerText: CSSProperties = {
  color: colors.textDimmer,
  fontSize: '11px',
  margin: 0,
};

export const footerLink: CSSProperties = {
  color: colors.accent,
  textDecoration: 'none',
};

export const footerLogo: CSSProperties = {
  maxHeight: '32px',
  margin: '0 auto',
  display: 'block',
  opacity: 0.7,
};

// Torrent availability card styles
export const availabilityCard: CSSProperties = {
  background: 'linear-gradient(135deg, #1a2e1a 0%, #1a1a1a 100%)',
  borderRadius: '12px',
  padding: '20px',
  marginBottom: '24px',
  borderLeft: `4px solid ${colors.accentGreen}`,
};

export const availabilityCardNoTorrents: CSSProperties = {
  ...availabilityCard,
  background: 'linear-gradient(135deg, #2a2a2a 0%, #1a1a1a 100%)',
  borderLeft: `4px solid ${colors.textMuted}`,
};

export const availabilityHeader: CSSProperties = {
  color: colors.accentGreen,
  margin: '0 0 12px 0',
  fontSize: '13px',
  fontWeight: 600,
  textTransform: 'uppercase' as const,
  letterSpacing: '1px',
};

export const availabilityHeaderNoTorrents: CSSProperties = {
  ...availabilityHeader,
  color: colors.textMuted,
};

export const availabilityText: CSSProperties = {
  color: colors.textSecondary,
  fontSize: '14px',
  lineHeight: 1.6,
  margin: '0 0 12px 0',
};

export const availabilityStats: CSSProperties = {
  display: 'flex' as const,
  flexWrap: 'wrap' as const,
  gap: '16px',
  marginTop: '12px',
};

export const availabilityStat: CSSProperties = {
  color: colors.textMuted,
  fontSize: '13px',
  margin: '0 0 4px 0',
};

export const availabilityStatValue: CSSProperties = {
  color: colors.accentGreen,
  fontWeight: 600,
};

export const availabilityStatValueMuted: CSSProperties = {
  color: colors.textSecondary,
  fontWeight: 600,
};
