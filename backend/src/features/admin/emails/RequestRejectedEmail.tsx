/**
 * Request Rejected Email Template
 *
 * Sent to users when their movie/TV show request is rejected or canceled.
 * Features a cinematic hero header with red accent theme.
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
import { RequestRejectedEmailProps } from './types';
import * as styles from './styles';
import { colors } from './styles';
import { joinUrl } from './urls';

export function RequestRejectedEmail({
  appUrl,
  requestId,
  mediaId,
  toName,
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
  rejectionReason,
}: RequestRejectedEmailProps) {
  // Construct media details URL based on type (Movie → /movie/:id, TV Show → /tv/:id)
  const mediaDetailsUrl = joinUrl(appUrl, mediaType === 'Movie' ? 'movie' : 'tv', mediaId);

  return (
    <Html lang="en">
      <Head>
        <style>{styles.darkModeCss}</style>
      </Head>
      <Body className="email-body" style={styles.body}>
        <table
          role="presentation"
          width="100%"
          cellPadding="0"
          cellSpacing="0"
          style={{ width: '100%', backgroundColor: colors.background }}
          bgcolor={colors.background}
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
                We're sorry to let you know that your request for this {mediaTypeLower} could not be fulfilled at this time.
              </Text>

              {/* Rejection Reason Card - Red theme */}
              <Section
                className="email-info-card"
                style={{
                  ...styles.infoCard,
                  borderLeft: `4px solid ${colors.accentRed}`,
                  background: 'linear-gradient(135deg, #2e1a1a 0%, #1a1a1a 100%)',
                }}
              >
                <Text style={{ ...styles.infoCardHeader, color: colors.accentRed }}>
                  Reason
                </Text>
                <Text className="email-text-secondary" style={{ ...styles.infoCardText, marginBottom: 0 }}>
                  {rejectionReason || 'No specific reason provided.'}
                </Text>
              </Section>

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
                        <span style={styles.infoCardLabel}>Year:</span> {mediaYear}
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

              {/* Encouragement Section */}
              <Section className="email-secondary-card" style={styles.secondaryCard}>
                <Text className="email-text-muted" style={styles.secondaryCardHeader}>
                  What's next?
                </Text>
                <Text className="email-text-secondary" style={styles.secondaryCardText}>
                  You can browse and request other titles at any time.<br />
                  We appreciate your understanding!
                </Text>
              </Section>

              {/* CTA Button */}
              <Section style={styles.buttonContainer}>
                <Link href={mediaDetailsUrl} style={styles.primaryButton}>
                  Browse Other Titles
                </Link>
              </Section>

            </Section>

            {/* Footer */}
            <Section className="email-footer" style={styles.footer}>
              <Text className="email-text-muted" style={styles.footerRequestId}>
                Request ID: {requestId}
              </Text>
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
export default RequestRejectedEmail;
