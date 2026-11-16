# Plex webhook (optional)

With a webhook, your Plex server tells Drovie the moment something happens,
instead of Drovie finding out at the next library sync:

- a requested movie or episode is added, so the request is marked available
  and the requester is notified within seconds;
- someone finishes watching something, so it counts toward their taste
  profile, For You and "Sharpen your picks" straight away.

You don't need it. Without it, the library sync and a nightly pass over each
person's Plex watch history catch the same things, just later.

Webhooks are a **Plex Pass** feature of the Plex account that owns the server.

## Turn it on

**During setup:** on the Extras step, choose **Turn on and show the URL** on
the Plex webhook card.

**Later:** go to **Settings › Connections › Plex › Instant updates**, tick **Accept webhooks**,
choose **Create key** and save.

Either way you get a URL like this:

```
https://drovie.example.com/api/webhooks/plex-event?api_key=…
```

Copy it straight away. The key is stored hashed, so the full URL is shown only
once. If you lose it, make a new key there (Replace key), which also stops the old URL
working.

## Add it in Plex

1. Open Plex Web, signed in as the server owner.
2. Go to **Settings › Webhooks** (under your account, not under the server).
3. Choose **Add Webhook**, paste the URL and choose **Save Changes**.

Plex's form takes only a URL, which is why the key goes in `?api_key=` rather
than in a header.

Plex has to be able to reach that address. If Drovie is only reachable on
your home network, use its LAN address (for example
`http://192.168.1.20:3000/api/webhooks/plex-event?api_key=…`).

## Check it works

Play something in Plex and let it finish, or add a new item to a library.
**Settings › Connections › Plex › Instant updates › Show recent calls** lists each call Plex made and
how Drovie answered it:

- **401**: the key in the URL is wrong or was replaced. Make a new one and
  update Plex.
- **403**: the caller's IP is not on the **Allowed IP addresses** list.
- **503**: webhooks are switched off in Settings.

Watches only count toward a person's taste profile when the Plex account that
watched matches a Drovie user, by Plex account or by username. Anything that
doesn't match is picked up by the nightly pass instead.
