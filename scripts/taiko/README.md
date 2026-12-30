# Taiko arcade records

The browser extension reads the signed-in player's recent charts every 15 minutes while Brave is running, except during Hiroba maintenance (05:00–07:00 Japan time). It uses the refresh action on Donder Hiroba. It never changes favourites, account details or game settings. The first read saves a local baseline of up to 1,000 charts. Later reads stop when they reach a known row. A different selected player stops the sync.

Hiroba lists a chart once and moves it up after a replay. The counter difference gives the number of plays since the last read. A newly seen chart counts as one. Scores and judgements describe the chart record that Hiroba displays, which can be a personal best. They cannot reconstruct every individual attempt. If a chart changes three times between reads, one entry says three plays. A chart that has dropped out of the history can be missed.

The extension uses the MIT-licensed [A Better Taiko Hiroba](https://github.com/HicirTech/A-Better-Taiko-Hiroba) parser, refresh token reader, maintenance schedule and incremental reader. The build pins its Git revision and includes its licence. To update it, review the upstream change, update the revision in [build.mjs](build.mjs), then rebuild and run the bundled test. The public [taiko.wiki catalogue](https://taiko.wiki/api/v1/song/all) supplies stars when a title matches exactly once. No individual searches are sent to the catalogue.

## Setup

1. Generate a random dedicated `TAIKO_TOKEN` of at least 32 characters. Configure it on both Infovore services and include `taiko` if using a `SOURCES` allowlist. The extension targets this project's HTTPS domain. For another host, change the destination in the worker and manifest together.
2. Run `npm ci --ignore-scripts && npm run build && npm test` in this directory. Copy `dist` to a private permanent folder readable by Brave. Inside that folder, create a mode-600 `config.json` containing `{"token":"<your dedicated token>"}`. Do not share the configured folder.
3. Sign in to [Hiroba](https://donderhiroba.jp/) in Brave and select the correct card. In `brave://extensions`, enable developer mode and use **Load unpacked** on that folder. Click the toolbar action for an immediate sync. After updating the files, reload the extension at the same path to retain the baseline.
4. Verify the badge and [platform page](https://infovore.skyhong.tw/platforms/taiko). **OK** means Infovore acknowledged a batch, even when there were no changes. **Zz** means maintenance. For **AUTH** sign in again, for **CARD** check the selected card, for **CFG** check the local file. **UP** and **READ** signal a Hiroba refresh or page reading failure. **SEND** keeps the pending batch for retry. The extension stores only the local baseline, a player fingerprint and any pending batch. The server receives no browser credentials, player number, shop, raw page or play time.

## API

`POST /api/ingest/taiko` takes a dedicated Bearer token and JSON with a `results` array (up to 1,000 rows and 1 MiB). An empty batch records a successful check. A scorecard with a known date can be imported as follows.

```json
{"results":[{"day":"2026-01-01","dateBasis":"confirmed","title":"Example","difficulty":"oni","stars":6,"score":820000,"good":302,"ok":65,"bad":15,"plays":1}]}
```

The extension can match known scorecards against the first read by setting `confirmed` in its private configuration to the same array. Matching uses title, difficulty, score and judgements. The other baseline records stay local. Subsequent results use `dateBasis: "observed"` with the first observed Taipei date and include `genre` (0–8) and `stageCount` for deduplication. Only an opaque revision ID is retained from those two fields. Difficulty is one of `easy`, `normal`, `hard`, `oni`, `ura`. Stars are optional.

`GET /api/taiko.json` returns totals and the most recent 100 records. Use `GET /api/activities.json?source=taiko&limit=100&offset=0` for the paginated public archive. Sync freshness is available on `/status`. A sync time describes a browser check, independent of the dates on the records.
