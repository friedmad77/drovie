/**
 * Media Available Email Template
 *
 * Sent to users when their requested movie/TV show becomes available on Plex.
 * Features a cinematic hero header with optional clearLogo and prominent "Watch Now" button.
 */

import {
  Html,
  Head,
  Body,
  Container,
  Section,
  Text,
  Link,
  Img,
  Heading,
} from '@react-email/components';
import { MediaAvailableEmailProps } from './types';
import * as styles from './styles';
import { joinUrl } from './urls';

export function MediaAvailableEmail({
  toName,
  appUrl,
  plexUrl,
  mediaTitle,
  mediaType,
  mediaTypeLower,
  mediaYear,
  mediaRuntime,
  mediaOverview,
  mediaGenres,
  mediaDetails,
  mediaBackground,
  mediaClearLogo,
}: MediaAvailableEmailProps) {
  return (
    <Html lang="en">
      <Head>
        <style>{styles.darkModeCss}</style>
      </Head>
      <Body className="email-body" style={styles.body}>
        {/* Full-width wrapper so clients consistently apply background */}
        <table
          role="presentation"
          width="100%"
          cellPadding="0"
          cellSpacing="0"
          style={{ width: '100%', backgroundColor: styles.colors.background }}
          bgcolor={styles.colors.background}
        >
          <tr>
            <td align="center" style={{ padding: '24px 12px' }}>
              <Container className="email-container" style={styles.container}>
                <Section className="email-card email-card-bg" style={styles.card}>

            {/* Hero Header with Background Image */}
            <Section
              style={{
                ...styles.heroSection,
                backgroundImage: mediaBackground ? `url('${mediaBackground}')` : undefined,
              }}
            >
              {/* Table-based layout for email-compatible vertical alignment */}
              <table width="100%" cellPadding="0" cellSpacing="0" style={{ height: '220px' }}>
                <tr>
                  <td
                    className="email-hero-gradient"
                    style={{
                      ...styles.heroGradient,
                      verticalAlign: 'bottom',
                      textAlign: 'center',
                      padding: '0 20px 20px 20px',
                    }}
                  >
                    {/* Conditional ClearLogo or Text Title */}
                    {mediaClearLogo ? (
                      <Img
                        src={mediaClearLogo}
                        alt={mediaTitle}
                        style={styles.heroClearLogo}
                      />
                    ) : (
                      <Heading as="h1" style={styles.heroTitle}>
                        {mediaTitle}
                      </Heading>
                    )}
                  </td>
                </tr>
              </table>
            </Section>

            {/* Content Section */}
            <Section className="email-content email-card-bg" style={styles.contentSection}>

              {/* Greeting */}
              <Text className="email-text-primary" style={styles.greeting}>
                Hi {toName},
              </Text>

              <Text className="email-text-secondary" style={styles.paragraph}>
                Great news! Your requested {mediaTypeLower} is now available to watch on Plex.
              </Text>

              {/* About this Media Card */}
              <Section className="email-info-card" style={styles.infoCard}>
                <Text style={styles.infoCardHeader}>
                  About this {mediaType}
                </Text>

                {mediaOverview && (
                  <Text className="email-text-secondary" style={styles.infoCardText}>
                    {mediaOverview}
                  </Text>
                )}

                {(mediaYear || mediaRuntime) && (
                  <Text className="email-text-muted" style={styles.infoCardMeta}>
                    {mediaYear && (
                      <>
                        <span style={styles.infoCardLabel}>{mediaType === 'episode' ? 'Aired:' : 'Year:'}</span> {mediaYear}
                      </>
                    )}
                    {mediaYear && mediaRuntime && ' • '}
                    {mediaRuntime && (
                      <>
                        <span style={styles.infoCardLabel}>Runtime:</span> {mediaRuntime}
                      </>
                    )}
                  </Text>
                )}

                {mediaGenres && (
                  <Text className="email-text-muted" style={{ ...styles.infoCardMeta, marginBottom: mediaDetails ? '8px' : 0 }}>
                    <span style={styles.infoCardLabel}>Genres:</span> {mediaGenres}
                  </Text>
                )}

                {mediaDetails && (
                  <Text className="email-text-muted" style={{ ...styles.infoCardMeta, marginBottom: 0 }}>
                    <span style={styles.infoCardLabel}>Episodes:</span> {mediaDetails}
                  </Text>
                )}
              </Section>

              {/* CTA Button */}
              <Section style={styles.buttonContainer}>
                <Link href={plexUrl} style={styles.primaryButton}>
                  Watch on Plex
                </Link>
              </Section>

            </Section>

            {/* Footer */}
            <Section className="email-footer" style={styles.footer}>
              <Link href={appUrl}>
                <Img
                  src={joinUrl(appUrl, 'static/images/logos/daves-plex-banner.png')}
                  alt="Plex Server"
                  style={styles.footerLogo}
                />
              </Link>
            </Section>

                </Section>
              </Container>
            </td>
          </tr>
        </table>
      </Body>
    </Html>
  );
}

// Default export for Resend
export default MediaAvailableEmail;
