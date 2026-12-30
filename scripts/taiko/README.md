# Taiko arcade records

Run one collector per player. A Linux systemd timer or a Brave extension checks the signed-in player’s recent charts every 15 minutes, except during Hiroba maintenance (05:00–07:00 Japan time). It uses the refresh action on Donder Hiroba. It never changes favourites, account details or game settings. The first read saves a local baseline of up to 1,000 charts. Later reads stop when they reach a known row. A different selected player stops the sync.

Hiroba lists a chart once and moves it up after a replay. The counter difference gives the number of plays since the last read. A newly seen chart counts as one. Scores and judgements describe the chart record that Hiroba displays, which can be a personal best. They cannot reconstruct every individual attempt. If a chart changes three times between reads, one entry says three plays. A chart that has dropped out of the history can be missed.

Both collectors use the MIT-licensed [A Better Taiko Hiroba](https://github.com/HicirTech/A-Better-Taiko-Hiroba) parser, refresh token reader, maintenance schedule and incremental reader. The build pins its Git revision and includes its licence. To update it, review the upstream change, update the revision in [build.mjs](build.mjs), then rebuild and run the bundled test. The public [taiko.wiki catalogue](https://taiko.wiki/api/v1/song/all) supplies stars when a title matches exactly once. Duplicate titles require a unique fixed chart matching the number of judged notes. No individual searches are sent to the catalogue.

## Shared setup

1. Generate a random dedicated `TAIKO_TOKEN` of at least 32 characters. Configure it on both Infovore services and include `taiko` if using a `SOURCES` allowlist. Both collectors target this project's HTTPS domain. For another host, change the destination in `sync.js` and the manifest together.
2. Run `npm ci --ignore-scripts && npm run build && npm test` in this directory.
3. Use a private `config.json` with `{"token":"<dedicated token>","archive":true}`. Omit `archive` to publish only dated results. Enabling it publishes the entire available chart history, including the initial baseline. Keep the configured folder outside the checkout.

## Automatic ranking and artwork

Set `"archive":true,"rankings":true` to publish the cumulative play count for each regular chart. The next check upgrades an older baseline, even without a new play. The leaderboard combines difficulties for a title within its genre. It excludes Dan Dojo and never adds the dated log to the cumulative counts. The upstream history can omit older charts.

The Linux collector also supports `"artwork":true`. After successful syncs it checks the public archive and recent results for covers. It looks up metadata in the Japanese iTunes Search API using catalogue titles and artist names. No player identifiers, cookies or scores go to Apple. Matching requires the song title and a credited artist or Taiko soundtrack. Visitors load matching covers from Apple’s image CDN. Unmatched songs get a patterned initial based on the title.

The collector caches matches for 90 days, tries alternate queries after an hour, and revisits unresolved tracks every two weeks. It makes up to eight searches per run, spaced at least 3.2 seconds apart. New records and missing covers are handled without manual imports. Disabling a setting stops future uploads and keeps already published data.

## Dan Dojo

To check Dan Dojo alongside regular plays, set `"danRanks":[5,6,7]` in the private configuration. Each selected rank adds one detail request per check. Ranks 1–5 run from 五級 to 一級, and 6–15 from 初段 to 十段. Hiroba provides the stored course result and update date. Failed runs include only songs with recorded judgements. Repeated reads of the same result count once.

These songs appear in the dated log, separately from the regular chart archive. They carry `dan` and a shared `courseScore` in place of an individual `score`. The collector converts the official update time from Japan to Taipei and sends only the date.

## Linux timer

Use Node 22 or newer. The service runs once per activation and needs no display, installed browser or account password. It uses Playwright’s HTTP client, with redirects disabled. The host retains the session between runs and saves rotated cookies.

1. Create `~/.local/state/infovore-taiko` with mode 700. Store `config.json` and `session.json` there with mode 600. For the session, sign into [Donder Hiroba](https://donderhiroba.jp/) with “stay signed in”, select the correct card, and save only the site’s `_token_v2` cookie in [Playwright storage state format](https://playwright.dev/docs/api/class-apirequestcontext#api-request-context-storage-state). Keep other sites’ cookies and login credentials out of this file.
2. Check `WorkingDirectory` and `ExecStart` in the service against your checkout and Node paths. Install the units from this directory. A user timer that must run while logged out needs systemd lingering enabled for the service user.

```sh
install -d ~/.config/systemd/user
install -m 644 infovore-taiko.service infovore-taiko.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user start infovore-taiko.service
journalctl --user -u infovore-taiko.service -n 10
systemctl --user enable --now infovore-taiko.timer
```

After upgrading, rebuild before starting the service again. When Hiroba expires the session, renew only `session.json` and start the service. Preserve `state.json` for the player check, baseline and retries.

## Brave extension

1. Copy `dist` to a private permanent folder readable by Brave. Place the private `config.json` there with mode 600. The extension checks only while Brave is running.
2. Sign in to [Hiroba](https://donderhiroba.jp/) in Brave and select the correct card. In `brave://extensions`, enable developer mode and use **Load unpacked** on that folder. Click the toolbar action for an immediate sync. After updating the files, reload the extension at the same path to retain the baseline.
## Troubleshooting

Verify the log or badge and [platform page](https://infovore.skyhong.tw/platforms/taiko). **OK** means Infovore acknowledged a batch, even when there were no changes. **Zz** means maintenance. For **AUTH** sign in again, for **CARD** check the selected card, for **CFG** check the local file. **UP** and **READ** signal a Hiroba refresh or page reading failure. **SEND** keeps the pending batch for retry. Infovore receives no browser credentials, player number, shop, raw page or play time.

## API

`POST /api/ingest/taiko` takes a dedicated Bearer token and JSON with a `results` array (up to 1,000 rows and 1 MiB). An empty batch records a successful check. A scorecard with a known date can be imported as follows.

```json
{"results":[{"day":"2026-01-01","dateBasis":"confirmed","title":"Example","difficulty":"oni","stars":6,"score":820000,"good":302,"ok":65,"bad":15,"plays":1}]}
```

Both collectors can match known scorecards against the first read by setting `confirmed` in the private configuration to the same array. Matching uses title, difficulty, score and judgements. Only exact matches receive a confirmed date. Subsequent results use `dateBasis: "observed"` with the first observed Taipei date and include `genre` (0–8) and `stageCount` for deduplication. The activity log retains only an opaque revision ID from those two fields. Difficulty is one of `easy`, `normal`, `hard`, `oni`, `ura`. Stars are optional.

The optional `charts` array accepts up to 1,000 scorecards per request with title, difficulty, score, good, ok, bad, optional stars an optional cumulative `plays` count and a private genre key. A new score replaces the previous one for the same title, genre and difficulty. Missing charts stay in the archive.

`GET /api/taiko.json` returns totals, the most recent 100 dated results and the complete archive in `data.extra.charts`. Song totals and shared ranks are in `data.extra.ranking`. Each chart has a confirmed `day` or `null`. Observed dates appear only in the activity log. Use `GET /api/activities.json?source=taiko&limit=100&offset=0` for the paginated dated log. Sync freshness is available on `/status`. A sync time describes a collector check, independent of the dates on the records.
