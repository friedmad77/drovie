# Privacy Policy

**Effective date:** November 16, 2026

This policy explains what information Drovie handles, where it goes, and who is responsible for it. Drovie is made by Lowcontrast LLC ("Lowcontrast", "we", "us").

## The short version

- Drovie is **self-hosted**. Each Drovie server is run by its own administrator (often a friend or family member who shares their Plex library). Lowcontrast does not run, host or have access to those servers or the data on them.
- The **Drovie for Plex** app on iPhone, iPad and Apple TV talks to the Drovie server you connect it to, to Plex, and to a few image and video services. It contains no advertising, no tracking and no third-party analytics.
- Lowcontrast only receives information about you if you contact us, or through the aggregated statistics Apple provides to app developers.
- If a server's administrator turns on the optional **Drovie push relay**, Lowcontrast passes that server's iPhone notifications on to Apple. The relay can't read them and keeps no personal information (see below).

## What this policy covers

- **The Drovie server and web app**, the open-source software that an administrator installs on their own computer.
- **Drovie for Plex**, our app for iOS, iPadOS and tvOS.

## Self-hosted Drovie servers

When you sign in to a Drovie server, that server's administrator is responsible for your information, not Lowcontrast. If you have questions about how a particular server uses your data, or want your data deleted, ask the person who runs it. Lowcontrast cannot see, change or delete data on a server it doesn't run.

So that you know what to expect, here is what the Drovie software stores on the server you sign in to:

- **Account details from Plex:** your Plex username, display name, email address, profile picture link, Plex account ID, and the Plex sign-in token Drovie uses to act on your behalf.
- **What you do in Drovie:** the movies and episodes you request, follow or add to your watchlist, and your notification preferences.
- **Taste and recommendations:** titles you like or dislike, your answers to the taste survey, and signals derived from what you watch on the connected Plex server, used to personalise recommendations.
- **Notifications:** if you turn them on, a web push subscription for your browser or a device token for the Drovie for Plex app.
- **Activity log:** sign-ins, searches, titles viewed, requests and settings changes, with the time and, if the administrator leaves it on, your IP address and browser or device type. Records older than 365 days are deleted by default; the administrator can change this or turn the log off.
- **Sign-in sessions:** tokens that keep you signed in.

To do its job, the server sends some information to other services the administrator has set up:

- **Plex** (plex.tv and the administrator's Plex Media Server), to sign you in and to check what is in the library.
- **Movie and TV information services**: The Movie Database (TMDB), OMDb, Fanart.tv and Trakt. The server sends them titles and IDs to look up, not your personal details.
- **YouTube**, to fetch trailers.
- **Download tools** the administrator chooses, such as Radarr, Sonarr, Jackett, Prowlarr or put.io. These receive the titles being requested.
- **Email providers** (the administrator's mail server or Resend), which receive your email address and the message when Drovie emails you.
- **Push services** run by Apple, Google or Mozilla, which receive the notification and your device or browser address when Drovie sends you a push notification.
- **The Drovie push relay**, only if the administrator turns it on. See the next section.
- **Error reporting**, only if the administrator configures their own Sentry account. In that case errors, and recordings of sessions where an error happens, are sent to the administrator's Sentry project.

Each of these services has its own privacy policy.

## The Drovie push relay

Apple only delivers notifications to the Drovie for Plex app from a server that holds Lowcontrast's Apple signing key, which self-hosted servers don't have. So that those servers can still notify iPhone and iPad users, Lowcontrast runs an optional push relay at push.drovie.app that passes their notifications on to Apple.

- **It's off unless the administrator turns it on.** The administrator is asked during setup and can change it later in the server's settings. A server that has its own Apple key never uses it. Browser notifications and the in-app inbox never go through the relay.
- **It can't read your notifications.** Titles, names and posters are encrypted on the server so that only your device can read them. The relay only sees a generic "You have a new notification". Older app versions that can't decrypt notifications show that generic text instead.
- **What passes through it:** to deliver a notification, the relay receives your device's push token and the encrypted notification and hands them straight to Apple. It does not store or log either.
- **What it keeps:** an anonymous ID and secret for each server that registers (the secret is stored only as a hash), the date it registered, how many notifications it sent each day (to enforce a daily limit), and, to limit how many servers can register from one address, a salted hash of the server's IP address with a daily count. It doesn't keep user names, email addresses, titles, device tokens or IP addresses.
- **Hosting:** the relay runs on Cloudflare, which processes the requests on our behalf and may keep short-lived operational logs.

The server contacts the relay only when it has a notification to send to an iPhone or iPad. If the relay is turned off, nothing more is sent to it.

## Drovie for Plex (iOS, iPadOS and tvOS)

The app doesn't collect information for Lowcontrast. It contains no advertising, does not track you across other apps or websites, and has no third-party analytics or crash-reporting SDKs.

The app connects to:

- **The Drovie server you choose.** Everything you do in the app (requests, watchlist, taste, notification settings) is sent to and stored on that server, as described above.
- **Plex.** You sign in through plex.tv, and the app plays videos directly from the Plex Media Server you have access to. Plex reports what you watched back to that server so it can mark it as watched.
- **Image and video services:** TMDB for posters and artwork, and YouTube for trailers and thumbnails. These services see your device's IP address when it loads an image or video, as with any website.
- **Apple Push Notification service**, if you allow notifications. Your Drovie server sends notifications to your device through Apple, either directly or, if its administrator has turned it on, through the Drovie push relay described above.

On your device, the app keeps your sign-in tokens in the iOS Keychain and caches artwork and lists so it opens quickly. Signing out clears your account's cached data from the device.

If you choose to share crash reports and diagnostics with app developers in your device settings, Apple sends Lowcontrast anonymous crash reports and usage statistics. You can turn this off at any time in Settings › Privacy & Security › Analytics & Improvements.

We'll update this policy before adding anything else that sends information to Lowcontrast, such as product analytics.

## When you contact us

If you email us, we keep your message and email address so we can reply, and we use them only for that. We delete them when we no longer need them.

## What we don't do

We don't sell your information, share it for advertising, or use it to build profiles of you. We don't receive the contents of any self-hosted Drovie server, and the push relay can't read the notifications it passes on.

## Children

Drovie isn't directed at children under 13, and we don't knowingly collect information from them. Server administrators decide who can use their servers.

## Your choices and rights

- **On a Drovie server:** ask its administrator to see, correct or delete your data. Administrators can delete user accounts in Drovie.
- **In the app:** sign out to remove your data from the device, or delete the app. You can turn notifications off in iOS Settings at any time.
- **With us:** email us to ask what we hold about you or to have it deleted. Depending on where you live, you may have further rights under laws such as the GDPR or the California Consumer Privacy Act, and we will honour them.

## Changes to this policy

If we change this policy, we'll post the new version here and update the effective date. If a change is significant, we'll also say so in the app or in the release notes.

## Contact

Lowcontrast LLC
Email: [privacy@lowcontrast.com](mailto:privacy@lowcontrast.com)
