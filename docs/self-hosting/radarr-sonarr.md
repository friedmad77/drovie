# Radarr and Sonarr

Drovie can hand requests to Radarr (movies) and Sonarr (TV) instead of
downloading them itself. You need Radarr 5 or later and Sonarr 4 or later.

- [Setup](#setup)
- [Approval](#approval)
- [What Drovie sends](#what-drovie-sends)
- [How TV episodes are matched](#how-tv-episodes-are-matched)
- [Anime](#anime)
- [Deleting a request](#deleting-a-request)

## Setup

1. In Drovie, open **Settings › Download client**.
2. On the Radarr or Sonarr card, enter its address and API key (in Radarr or
   Sonarr: Settings › General › API Key), then press **Test**.
   - Drovie runs in a container, so `localhost` is Drovie itself, not your
     host. Use the host's LAN address or the other container's name.
3. Choose the quality profile, root folder and (optionally) tags Drovie should
   use for new movies or shows.
4. Under **Download with**, set Movies to Radarr and TV to Sonarr. You can mix,
   for example Radarr for movies and put.io for TV.

Radarr and Sonarr use their own indexers (often through Prowlarr) and their own
download client; Drovie never sees either. Drovie's **put.io** mode is the
alternative: Drovie searches Jackett, ranks the results by your Release rules,
and an admin picks a release for Drovie to send to put.io. With **auto-pick**
(Settings › Downloads › Release rules) Drovie sends the top-scoring release
itself, for auto-approved users or for everyone; season packs are still picked
by hand. Radarr and Sonarr have no put.io download client,
so their modes need a client they support (qBittorrent, SABnzbd and so on). If
put.io is your only downloader, use put.io mode, or a third-party bridge such as
putioarr (which poses as a Transmission client) at your own risk.

## Approval

While a media type downloads with Radarr or Sonarr, new requests wait for an
admin as **Awaiting approval**. Admins, and users you turn on **Auto-approve**
for on the **Users** page (separately for movies and TV), skip the wait.

Pending requests appear on the **Requests** page. Approve sends them to Radarr
or Sonarr; Decline rejects them with a reason the requester sees. TV requests
are grouped by show and requester, so one approval covers all the episodes
someone asked for.

If Radarr or Sonarr refuses (wrong settings, show not found), the request stays
waiting and the reason is shown on its row, so you can fix the setting and
approve again.

## What Drovie sends

**Movies.** The movie is added to Radarr monitored, with your saved quality
profile, root folder, tags and minimum availability, and Radarr searches for it.
A movie Radarr already has is monitored again and searched if it has no file.

**TV.** Drovie never monitors a whole show. The series is added to Sonarr (or
reused if Sonarr has it) with no episodes monitored. Then only the requested
episodes are monitored, and Sonarr searches for those without a file. The series
itself stays monitored so Sonarr keeps looking for those episodes through RSS if
the first search finds nothing.

Request cards follow Radarr's or Sonarr's queue through queued, downloading,
importing and waiting for Plex. A request becomes available once the file shows
up in Plex. Drovie checks the queue every 10 seconds while something downloads
and every minute otherwise.

**Optional webhook.** For quicker updates, add a webhook in Radarr or Sonarr
(Settings › Connect › Webhook, On Grab and On Import) pointing at
`https://<your Drovie address>/api/arr/radarr/webhook` or `.../api/arr/sonarr/webhook`,
with that app's API key as the password (or `?apikey=<key>` on the URL).

To stop a Radarr or Sonarr download, delete the request (see below); the
put.io cancel button isn't offered for them.

## How TV episodes are matched

Drovie gets show and episode information from TMDB. Sonarr uses TVDB. The two
usually number episodes the same way, but not always: anime is often split into
seasons differently or numbered straight through, and some shows have been
renumbered. So Drovie does not trust the season and episode number alone.

For each requested episode, Drovie looks for Sonarr's episode in this order:

1. **The same air date.** Air dates don't depend on numbering, so this works for
   anime and renumbered shows. If no episode aired that day, a day either side
   is tried (the two sites sometimes record a late-night premiere on different
   days).
2. **Several episodes on that date** (a double bill, or a season released all at
   once): the one with the same season and episode number wins, then the one
   with the same title.
3. **No air date match:** the same season and episode number, except for anime
   and specials (season 0), where numbers aren't reliable.
4. **Still no safe match:** Drovie monitors the whole season instead, so you get
   too much rather than the wrong episode. For anime, it picks the Sonarr season
   whose air dates cover the requested episode.

A show is treated as anime when its series type in Sonarr is Anime.

The same problem applies when Drovie checks whether an episode has reached Plex,
since Plex may number the show like TVDB. An episode counts as on Plex when Plex
has the same season and episode number, or when it is the only episode of the
show Plex has with the request's air date (a date two episodes share is never
used). Plex's air dates are picked up by the Plex library sync, so after
upgrading, a show is matched by date once the sync has next walked its episodes.

## Anime

With **Add anime as anime series** on (the default, on the Sonarr card), a show
Drovie adds to Sonarr goes in as series type Anime when TMDB lists it as Japanese
animation or TVDB tags it Anime. Sonarr then searches by absolute episode number,
which is how most anime releases are named. You can also pick an **Anime quality
profile** and **Anime root folder**; left on "Same as other shows", anime uses the
regular ones. Shows already in Sonarr keep the type you gave them. Turn the
setting off to add anime like any other show, with your regular series type.

## Deleting a request

Deleting a request tells Radarr or Sonarr to stop looking for it: the movie or
episode is unmonitored and any download of it in the queue is cancelled. Drovie
never deletes files, and the movie or series stays in Radarr or Sonarr. If
another user still has a request for the same movie or episode, it stays
monitored.

An episode that was only covered by a whole-season fallback stays monitored
after its request is deleted; unmonitor it in Sonarr if you need to.
