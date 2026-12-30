# infovore

<img src="assets/brand/life-rings-lockup.png" alt="infovore — 生活年輪" width="240">

A durable personal lifelog — aggregating what I play, watch, read, listen to,
and attend, with a public timeline, feeds, status cards, yearly Wrapped, and
an MCP endpoint for AI tools.
**[See the cards live →](https://infovore.skyhong.tw)**

<table>
  <tr>
    <td width="50%" valign="top"><a href="https://infovore.skyhong.tw"><img width="100%" alt="Backloggd" src="https://infovore.skyhong.tw/card/backloggd.webp"></a></td>
    <td width="50%" valign="top"><a href="https://infovore.skyhong.tw"><img width="100%" alt="stats.fm" src="https://infovore.skyhong.tw/card/statsfm.webp"></a></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="https://infovore.skyhong.tw"><img width="100%" alt="Kitsu" src="https://infovore.skyhong.tw/card/kitsu.webp"></a></td>
    <td width="50%" valign="top"><a href="https://infovore.skyhong.tw"><img width="100%" alt="Simkl" src="https://infovore.skyhong.tw/card/simkl.webp"></a></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><a href="https://infovore.skyhong.tw"><img width="50%" alt="Hardcover" src="https://infovore.skyhong.tw/card/hardcover.webp"></a></td>
  </tr>
</table>

## Architecture

The data is the point — cards are just the first way to look at it. The code
is split into three layers so a new source or a new way of presenting the
data can be added independently:

```
sources/  ──fetch + normalize──▶  data/  ──read-only──▶  output/
(one file per platform)        (unified model, cache)    (one file per format)
```

- **`src/sources/`** — one module per platform. Each fetches/scrapes its
  source and normalizes the result into a `SourceSnapshot` (see below). All
  the platform-specific mess (HTML scraping, Anubis proof-of-work solving,
  OAuth, JSON:API quirks) is contained here and never leaks past this layer.
- **`src/data/`** — `types.ts` defines the snapshot and durable Activity v2
  models; SQLite stores last-good snapshots, sync runs, and the deduplicated
  activity timeline. The in-memory cache is restored from SQLite at startup,
  so an upstream outage or restart does not blank the site.
- **`src/output/`** — one module per rendered format. Today that's Satori
  SVG/PNG/WebP cards; each card reads only `SourceSnapshot` fields, never a
  source's raw shape.

The unified model (`src/data/types.ts`):

- **`MediaEntry`** — one normalized activity item: `source`, `kind` (game /
  anime / manga / movie / show / book / music / video / event), `title`, `image`, `status`,
  `activityAt`, `rating`, and a small `extra` bag for the long tail that
  doesn't generalize (platform/playtime, episode counts, author, ...).
- **`SourceSnapshot<TExtra>`** — one refresh cycle's worth of data for a
  source: `profile`, headline `stats` counters, the normalized `entries`,
  and a typed `extra` for whatever genuinely doesn't fit `entries`/`stats`
  (e.g. stats.fm's weekly top-albums/top-artists leaderboard has no
  per-item date, so it isn't an "entry").

**Adding a source**: add `src/sources/<name>.ts` exporting a
`fetch<Name>(): Promise<SourceSnapshot<...>>`, register it in the
`fetchers` map in `src/index.ts`. No output module needs to change.

**Adding an output**: add a module under `src/output/` that reads
`SourceSnapshot` and register it (in `src/index.ts`'s `cards` map, or its
own registry for a non-card output like a feed). No source module needs to
change.

### Pages

The five destinations (Home, Now, Time, Platforms, Archive) are the header row on
wide screens and a bottom bar on phones. `src/output/pages.ts` holds that shell and
`src/output/log.ts` the two ways every page lists activities: `activityLog`, rows
under Taipei day headings for things that happened, and `posterShelf`, covers for
things still in progress or queued. Rows per recorded day (`src/output/days.ts`)
are shared by Health, Dayflow, PocketLog, ComputAI and Places. Status codes from
the platforms are put into words in `src/output/activity-meta.ts`.

## Sources

| Service | Method |
|---|---|
| Dayflow | macOS companion reads bundled MCP and pushes daily snapshots |
| [PocketLog](https://github.com/skyhong2002/PocketLog) | The ingest service reads derived phone activity cards from the owner's PocketLog server with a journal device key (`/platforms/pocketlog`) |
| [ComputAI](https://github.com/Sean-Hawks/computai) | macOS companion pushes a rolling 30-day report of AI agent usage (aggregates only) |
| [Taiko no Tatsujin](scripts/taiko/README.md) | A Linux timer or Brave extension syncs arcade chart records from Donder Hiroba to `/platforms/taiko`, with undated scores listed separately |
| [Backloggd](https://backloggd.com/u/skychopath/) | HTML scrape (no public API) |
| [Kitsu](https://kitsu.app/users/skyhong2002) | Official JSON:API |
| [stats.fm](https://stats.fm/skyhong2002) | Public API |
| [Simkl](https://simkl.com) | Official API (client ID + OAuth token via PIN flow) |
| [Hardcover](https://hardcover.app/@skyhong.tw) | Official GraphQL API (personal token). Replaced Goodreads, whose RSS feeds shut down in 2026; `/card/goodreads.*` redirects |
| [YouTube](https://urtube.observe.tw/skyhong.tw) | Mirrored from [urtube](https://urtube.observe.tw)'s public per-handle summary (stats, top channels, topics, per-day time) |

### Backloggd full-history backfill

The hourly Backloggd refresh only reads the ten newest journal games. To load
the whole account once (every played/playing/backlog/wishlist game, each game's
log with per-day playtime, reviews, lists and journal), crawl it into a JSON
archive and import that:

```sh
npx tsx src/backloggd-backfill.ts crawl  ~/backloggd-archive/<user>.json   # read-only, resumable, ~10 min
npx tsx src/backloggd-backfill.ts import ~/backloggd-archive/<user>.json --dry-run
npx tsx src/backloggd-backfill.ts import ~/backloggd-archive/<user>.json   # run where DATABASE_PATH lives
```

Import also fills the browsable library (every list, per-game log summary,
reviews, lists, journal) shown below the recent games on `/platforms/backloggd`
and served at `/api/backloggd/library.json`. Once the archive sits next to the
database as `backloggd-archive.json` (override with `BACKLOGGD_ARCHIVE_PATH`),
the hourly refresh runs a detached daily incremental sync: it re-walks the
lists, reviews, lists and journal, refetches only the logs of recently played
or new games, updates the archive in place and re-imports.

The archive holds review text, so keep it out of the repo. Import is
idempotent: games upsert as the same activities the hourly source writes (one
per game, dated by its last-played day) and per-day playtime keeps the ledger's
(game, day) watermark. It never touches the cached source snapshot, so cards
are unaffected. Backlog/wishlist/playing lists and games with no dates on
Backloggd stay in the archive only. List pages include extras (DLC, updates)
that the profile's headline counts leave out.

## Cards

Twenty-six cards in total — cross-source, combined and single-medium variants:
`now` (in-progress media, upcoming events and the latest item from each platform — the one to embed in a profile README), `activity-rhythm` (seven days of recording coverage),
`dayflow` / `dayflow-keywords` / `dayflow-categories` (computer time, keywords and categories), `ai-agents` / `ai-agents-light` (a plain 30-day summary of AI agent tokens, hours and models, in GitHub's dark and light palettes), `backloggd` (10 recent games), `kitsu` / `kitsu-anime` / `kitsu-manga`,
`statsfm` / `statsfm-albums` / `statsfm-artists`,
`simkl` / `simkl-shows` / `simkl-movies`, `hardcover`,
`youtube` / `youtube-channels` / `youtube-topics`,
`health` (latest 3 recorded days each of sleep, workouts and steps; no efficiency score or lifetime totals), `health-sleep` (14 recorded wake-up days),
`health-sleep-stages` (stage proportions and efficiency), `health-exercise`, `health-steps`.

Health cards use Taipei time and the official Health Connect logo. Missing
sleep stages remain unknown; efficiency is not a Garmin sleep score. Step
history shows the latest positive recorded days, not missing days as zero.
All five variants refresh together after Android sync, including direct embeds.

Encoded PNG/WebP responses share a least-recently-used cache of at most 64
entries and 32 MiB of encoded bytes. Old content hashes are evicted as snapshots
change; oversized responses are served without caching. This bounds retained
encodings, not active rendering work or total process memory. Eviction preserves
the existing content-derived ETags and HTTP cache policy.

Each card is served as **svg** (vector), **png**, or **webp** — the previews
above use webp (≈10× smaller than the SVG), so this page loads fast.

## Endpoints

- `GET /` — home: what is in progress, the last seven days hour by hour, time by platform, and each platform's total and newest entry
- `GET /platforms` / `/platforms/{source}` — per-platform local mirror pages. In a browser, an unknown platform, one that has not synced yet and an invalid Wrapped year get a readable page with a way on; other clients keep plain text (same status codes)
- `GET /stats` — time by platform; `?window=last24h|last28d|day|week|month|year|allTime` picks the period (default `last28d`)
- `GET /cards` — share card gallery with SVG/PNG/WebP links and copyable Markdown
- `GET /profile` — archive: search, years in review, latest additions and entries per platform
- `GET /now` — current media, upcoming events, and recent activity
- `GET /wrapped/{year}` — annual cross-media recap
- `GET /status` — service status overview (JSON)
- `GET /card/{name}.{svg,png,webp}` — a card; `?scale=1..3` for raster (default 2)
- `GET /api/{source}.json` — a source's normalized `SourceSnapshot` (raw cached data)
- `GET /api/health.json` — Health Connect's public-safe aggregate snapshot
- `GET /api/activities.json?limit=100` — persisted, deduplicated public activity timeline
- `GET /feed.json` / `GET /feed.xml` — JSON and RSS activity feeds
- `GET /api/wrapped/{year}.json` — machine-readable annual recap
- `POST /api/ingest/events` — authenticated private-ingest service (JSON)
- `GET /api/ingest/health-connect/status` — authenticated Android sync status
- `POST /api/ingest/health-connect` — authenticated private Health Connect batches
- `POST /api/ingest/computai/reports` — authenticated ComputAI 30-day report
- `GET /api/ingest/location/status` / `POST /api/ingest/location/batches` —
  authenticated private location history from the Android companion
- `GET /location` — private location page (data-free shell; unlocked in the tab
  with the location token, reads `GET /api/location/day?day=` and
  `GET /api/location/status`, both `Authorization: Bearer`)
- `POST /mcp` — stateless MCP Streamable HTTP endpoint
- `GET /healthz` — freshness-aware health check (`healthy`, `degraded`, or `unhealthy`).
  Each source has `fresh` (within `MAX_SOURCE_AGE_HOURS`, which alone decides the
  overall status) and, since this release, `delayed`/`delayAfterHours`: its own
  delay threshold, shorter for device-pushed Health (24 h, `PUSHED_DELAY_HOURS`).
  `/status` and `/status.json` carry the same two fields and the page and the
  homepage cards use them
- `GET /robots.txt` — served from gateway memory (never proxied, so a busy
  backend cannot 5xx it); disallows `/api/` and `/mcp` and names the sitemap
- `GET /sitemap.xml` — stable public HTML pages only: Home, Now, Time, Platforms
  (each platform with a last-good snapshot, plus Manual events when any exist),
  Archive, Cards and each Wrapped year with public activity; rebuilt hourly

Every stable public page carries a self-referencing `<link rel="canonical">` on
`PUBLIC_BASE_URL` (default `https://$DOMAIN`), ignoring the request host and
query string. `/search` results are `noindex, follow` and claim no canonical.

Every response carries a Content-Security-Policy whose `script-src` allows
inline scripts only by SHA-256 hash (no `'unsafe-inline'`; Cloudflare's beacon
host stays allowed). Inline scripts therefore live as fixed strings in
`src/output/scripts.ts` and are emitted with `inlineScript()`; data reaches them
through the DOM, never by interpolation, and inline event handlers are not
used. `tests/inline-scripts.test.ts` crawls the pages and checks every inline
script against the header.

Embed a card anywhere with `<img src="…/card/kitsu.webp">`.

## macOS Dayflow sync

Dayflow on macOS is an additional push source, using its bundled MCP helper.
The companion refreshes recent days every 15 minutes and reconciles older dates
in the background. `/platforms/dayflow`, `/card/dayflow.*`, Home, Now, and
`/api/dayflow.json` show daily/category aggregates and keywords recognized in activity descriptions.
The keyword card separates general recent terms from topics that stand out
against the preceding 90 days. Full activity text and raw app lists stay private. Computer time is separate from media totals to avoid overlap.
Set a dedicated `DAYFLOW_TOKEN`; see [setup and sync semantics](scripts/DAYFLOW.md).
Optional `DAYFLOW_AI_BASE_URL`, `DAYFLOW_AI_API_KEY` and `DAYFLOW_AI_MODEL`
(default `sky-quality`) enable background semantic topic grouping. Only sanitized
activity titles reach the configured gateway. Persisted topics replace local
keyword extraction on pages, daily summaries and the word cloud; tools and
low-confidence labels are excluded. AI failure retains existing classifications.
Without a configured provider, local keyword extraction continues.

## Phone activity

Phone screen activity is no longer recorded by infovore: the Android
companion's Dayflow-style recorder, the `/api/ingest/dayflow-phone/*` ingest,
the `/phone` private timeline and the 手機足跡 platform were removed in favour of
[PocketLog](https://github.com/skyhong2002/PocketLog), a separate self-hosted
activity journal. `DAYFLOW_PHONE_TOKEN` is ignored. Existing
`dayflow_phone_*` tables (screen text, thumbnails, cards) are dropped on boot.

PocketLog's phone activity comes back as the **PocketLog** platform. With
`POCKETLOG_URL` (an origin such as `http://pocketlog-production-server-1:8080`)
and `POCKETLOG_TOKEN` (a 64-hex **journal** device key issued in PocketLog under
設定 → 連線與裝置) set, the ingest service reads `GET /v1/workspace` and the
paged `GET /v1/activities` every `POCKETLOG_SYNC_INTERVAL_MINUTES` (default 15):
the last 3 days on each run, 35 days once a day, and up to 400 days the first
time or after the PocketLog journal is deleted. Each successful read also removes
mirror rows absent from that range. Infovore mirrors activity intervals and effective
categories. With the Dayflow AI provider configured, it also backfills up to 400 days
once and uses sanitized AI or owner-written card titles to classify PocketLog projects,
topics and works with Dayflow's rules. Raw titles, summaries, app lists and screen
content stay in PocketLog. Without model results, only project and activity labels
from the fixed vocabulary are shown. The public page uses Dayflow's layout for daily summaries, categories,
and recurring labels. `/api/pocketlog.json` uses the same `{ fetchedAt, data }`
format as Dayflow, and `pocketlog`, `pocketlog-keywords`, and
`pocketlog-categories` are available as share cards. Device keys
last at most 90 days, so reissue the key before it expires; a refused key shows on
`/status` and `/healthz`. In production the `ingest` service joins the
`pocketlog-production_default` network to reach PocketLog, which listens only on
localhost and its own network.

## macOS ComputAI sync

[ComputAI](https://github.com/Sean-Hawks/computai) tracks Claude Code and Codex
usage across several machines. A small companion pushes its rolling 30-day
report every hour: tokens, agent hours, peak parallel sessions, prompt-cache
share, model shares and tokens per day. Spend, plan value, rank and badges stay
on the Mac, and the ingest schema drops any field it does not know. The report
feeds `/platforms/computai` (models, the Claude Code/Codex split and tokens per
day) and
`/card/ai-agents.*` (dark) and `/card/ai-agents-light.*`, meant to be paired with
`<picture>` in a GitHub profile README. The same companion sends work
segments: spans when a session was producing output, using ComputAI's rule that
requests less than five minutes apart are continuous. Segments within 15 minutes
of each other form one work block on Home and Now ("AI agents · 1h 10m", with its
sessions, agents and projects); they add an AI agents lane to the activity
rhythm, count toward recorded time (overlaps once) and get their own row in Time
by platform. Agent work stays out of the word cloud and the Now card.
Set a dedicated `COMPUTAI_TOKEN`; see [setup](scripts/COMPUTAI.md).

## Android Health Connect sync

The [`android/`](android/) companion app provides automatic read-only sync from
Android Health Connect, including data Garmin Connect writes there on Android
14+. Raw records remain in dedicated private SQLite tables and are never
included in the public timeline or feeds. Health Connect stores a copy from
every app that writes the same activity (Garmin, Fitbit, the phone pedometer),
so public aggregates read one data origin per data type and day, preferring
Garmin and falling back to other writers only for days Garmin did not record. `/platforms/health`,
`/card/health.*`, the homepage, time statistics, and `/api/health.json` expose
daily aggregates, recent workout summaries, and latest measurements. The health
page and JSON/MCP projection also publish sleep start/end times and normalized
sleep stages for the latest 30 recorded Taipei wake-up days, as requested for
the public sleep timeline. The page displays the latest 14 days on a shared
horizontal clock axis (8pm–12pm, extended for naps or outlying sessions), with
deep/light/REM/awake stages, recorded time asleep, and session sleep efficiency.
Missing or conflicting stages stay unknown and suppress efficiency; efficiency
is not Garmin's proprietary sleep score. This exposes sleep schedules publicly;
the `get_health_summary` MCP tool exposes the same safe projection. Record/device
identifiers, origins, notes, and raw heart-rate samples stay private. See
[`android/README.md`](android/README.md) for setup, permissions, and build steps.

## Android location history

The same companion records the phone's position (opt-in, a foreground service
with a visible notification) and imports Google Maps Timeline exports: the
on-device JSON export, the iOS export, and Takeout's `Records.json` and Semantic
Location History. It uploads points, visits and trips to
`/api/ingest/location/batches` with the token it already holds
(`LOCATION_TOKEN`, defaulting to `HEALTH_CONNECT_TOKEN`). They live in the
`location_points`, `location_visits` and `location_activities` tables (created
when missing on every boot, without a schema version bump) and never reach public pages, feeds, cards, the sitemap or MCP, except as the delayed regional summary of [Places](#public-places). `/location`
shows the latest position, a day's track on OpenStreetMap tiles, and its stays
and trips, after the token is entered; the token stays in that tab's memory.
Re-sent batches and re-imported files change nothing: points are keyed by
source and time, visits and trips by source and start (a newer export replaces
them).

### Fog of World

The ingest service mirrors Fog of World's Dropbox sync folder every
`FOG_SYNC_INTERVAL_MINUTES` (default 30) into `fog_tiles`, downloading only
files whose Dropbox revision changed and dropping the ones Fog of World
removed. It needs a Dropbox app with **Full Dropbox** access and only the
`files.metadata.read` and `files.content.read` scopes, and an offline refresh
token: set `FOG_DROPBOX_APP_KEY`, `FOG_DROPBOX_APP_SECRET`,
`FOG_DROPBOX_REFRESH_TOKEN` and `FOG_DROPBOX_PATH` (default
`/Apps/Fog of World/Sync`; a Dropbox in Chinese names it
`/應用程式/Fog of World/Sync`). Nothing is written to Dropbox. The files are
decoded as fog-machine documents them (512×512 Mercator tiles, 128×128 blocks
of 64×64 explored bits, each block checked against its stored count; see
`src/fog/tiles.ts`). `/location` shows the explored area and draws the fog
over the map from `GET /api/location/fog/{z}/{x}/{y}.png` (dark where
unexplored), with `GET /api/location/fog/status` for the totals; both need the
location token.

### Public Places

`/platforms/places` (and `GET /api/places.json`) publishes what the location
history and Fog of World say at the scale of regions and kilometres:

- the explored area on one zoomable map, with the last 7 days, 28 days and
  year of recorded tracks highlighted above it;
- the regions visited, with first and last day and day counts. A day counts
  only after a stay: at least an hour of fixes in the region, or a Timeline
  visit of 30 minutes or more. Passing through by train or road does not count.
  Fog of World adds the regions its (undated) history explored, at 0.2 km² or
  more, except those in `PLACES_FOG_IGNORE_REGIONS` (English names,
  comma-separated: corridors only ridden through). Every region shows its
  country's flag and its name in the local language when GeoNames has one;
- the distance per day over the last 30 days;
- trip modes from Timeline imports.

Now adds "Last seen around <region>". The rules live in
`src/location/public.ts`:

- **Delay.** Everything is `LOCATION_PUBLIC_DELAY_HOURS` (default 72) behind,
  cut at whole Taipei days. The fog map uses each tile's revision from before
  that cutoff (`fog_tile_history`, pruned after each sync). The Now line is
  `LOCATION_NOW_DELAY_HOURS` (default 24) behind. Each can be 12 to 1440 hours;
  the pages state the delay that is set.
- **Privacy zones.** Set `LOCATION_PRIVACY_ZONES="lat,lng,radiusMetres;…"`
  (500–20000 m) in the server env only, never in the repo. Points inside a zone
  count towards no region and no Now line. The public fog map draws zones as
  plain explored ground. Without a zone the feature stays off. It also needs
  `places` in `SOURCES` when that is set.
- **Resolution.** The public fog tiles (`GET /api/places/fog/{z}/{x}/{y}.png`)
  stop at zoom 9, about 300 m a pixel.
- **Regions.** Names come offline from GeoNames (CC BY 4.0) via
  `assets/regions.json`, rebuilt with `scripts/build-regions.mjs`. A region is a
  first-level division, or a county or city in Taiwan.
- **Never published:** coordinates, place names, visits and times of day.

## Run it yourself (Docker)

```sh
git clone https://github.com/skyhong2002/infovore.git
cd infovore
cp .env.example .env      # then edit .env with YOUR accounts
docker compose up -d --build
```

Open <http://localhost:3000>. That's it — no other services required.

The Compose setup mounts a named `infovore-data` volume at `/data`; activity
history survives image rebuilds and container replacement. For a non-Docker
run, `DATABASE_PATH` defaults to `./data/infovore.sqlite`.

Compose runs the public app and authenticated ingest boundary as separate
containers. They share only the SQLite WAL volume. Generate `INGEST_TOKEN`
with at least 32 random characters before enabling ingestion. The Traefik
overlay routes only `/api/ingest/*` to the write service.

Set only the sources you use via `SOURCES` in `.env` (e.g. `SOURCES=kitsu,statsfm`);
the rest are hidden. Every account id/username is an env var — see the comments
in `.env.example`, including how to get a Simkl client id + OAuth token.

YouTube tracking itself lives in [urtube](https://urtube.observe.tw): the
`youtube` source mirrors the public `/u/<handle>/summary.json` of
`URTUBE_HANDLE` (on `URTUBE_BASE_URL`) for the platform page, the cards and
the per-day time ledger. The urtube dashboard must be public. History import
and the Chrome capture extension live in urtube as well.

Set `URTUBE_DASHBOARD_TOKEN` (the urtube dashboard token, the `?key=` of the
private dashboard link) to also pull `/u/<handle>/intervals.json`: each watch's
clock time and measured or estimated seconds, which puts YouTube into the
activity rhythm and the recorded-time share on the overview. Only the event
id, timestamp, precision and seconds are stored; titles and video ids are not.

### Availability boundary

`npm start`, `npm run dev` and the Docker CMD enter through `src/server.ts`.
The public HTTP gateway imports no database or rendering modules. One isolated
application child owns the existing Repository, routes, source refreshes,
persistence and rendering, and listens only on an ephemeral loopback port.
`src/index.ts` exports the application for tests; it is no longer a standalone
server entrypoint. The separate ingest service and shared WAL format are unchanged.

- `/healthz` reads only the gateway's in-memory metadata observation. The app
  publishes metadata every second, without overlapping reads or queuing IPC
  updates. An observation older than **3 seconds**, a failed metadata read,
  absent startup observation or exited child yields **503 unhealthy**. Source
  ages keep advancing between observations; the existing source age limit and
  `degraded` semantics are not relaxed. `metadata` describes observation age and
  errors; `backend` describes admission capacity, independently of source ages.
- Public canonical `GET /` and `HEAD /` serve one last-good **real HTML** page
  in gateway memory, not a database/render per visitor. Backend readiness starts
  regeneration; a **60-second** clock refresh observes subsequent data/clock
  changes, and cache misses may retry with a **5-second** cooldown after settlement.
  There is one actual generation, no waiting queue, and it uses the same bounded
  backend admission pool. A header/body deadline marks a refresh error but never
  releases the running generation; a late genuine success is still captured.
  Startup without a successful page, or a page older than **15 minutes**, yields
  explicit **503**, never fabricated data. Auth/cookie, query, range and conditional
  variants bypass the shared snapshot and retain the existing proxy behavior.
  Each uncompressed page and its asynchronously generated gzip representation is
  capped at **2 MiB**; a bounded candidate may coexist during replacement. Non-200,
  empty, oversized, encoded, private, cookie-setting or unsupported-Vary responses
  do not replace the last-good page. `X-Home-Generated-At` records the **start** of
  the backend read; `Age` advances monotonically. `X-Home-Stale` and `X-Home-Error`
  disclose clock age and refresh/metadata failure without changing the HTML's true
  source-sync labels. The last-good page does **not** make `/healthz` healthy.
  Cache state is intentionally ephemeral: a gateway restart must seed a new page.
- Other routes stream through unchanged (including gzip, binary cards, Host,
  request bodies and MCP). Admission is bounded to **64 actual in-flight
  responses** (enough for the ~30 card images `/cards` requests at once), with no application waiting queue. A **3-second response-header
  deadline** yields an explicit 503; it does **not** cancel/retry a SQLite
  operation or free its slot before the real response finishes. Saturated
  admission also makes health unhealthy, even if metadata is fresh. Response
  bodies are streamed rather than buffered; an already-started body cannot be
  replaced by a JSON 503 if its producer later stalls.
- Anubis PoW uses one JavaScript worker, a 15-second deadline and no waiting
  queue. Identical work shares its promise; different concurrent work is rejected.
  Nonce order, SHA-256 and exhaustion (`null`) are preserved. Timeout/crash reject
  through the existing refresh failure/retry path, after worker termination.
  Failed termination keeps admission closed rather than spawning another worker.
- A blocked app is **not** killed or replaced on a timer: its DB operation may
  still be active. The gateway remains responsive and reports stale/unavailable
  state until the operation recovers or an operator intervenes. A confirmed
  child exit makes the production entrypoint exit nonzero, allowing the existing
  Compose restart policy to start one new owner. This is availability isolation,
  not a fix for shared-host disk contention.
- The container healthcheck (`scripts/container-health.sh`) is **ready once,
  then live**. Traefik routes only to healthy containers. A container reports
  unhealthy, so receives no traffic, until it has once been fully ready:
  `/healthz` healthy or degraded, a real homepage snapshot, and `/now` and
  `/stats` rendered by the backend. `scripts/deploy.sh` verifies readiness with
  the same script (`--ready`), so admission and deploy checks cannot disagree. From then on it probes only gateway liveness (`GET /livez`), so a
  later backend stall or stale upstream keeps the gateway's explicit 503s and
  last-good homepage reachable instead of becoming Traefik's 404 for the whole
  host. The marker is tied to PID 1's start time; a restarted container must
  qualify again. `/healthz` keeps its readiness and source-freshness semantics
  for monitors. The ingest service keeps its configuration `/healthz` check.
- Before opening SQLite, the app child reads the database file and its WAL once
  sequentially (4 MiB chunks, 60-second cap, advisory only) to populate the OS
  page cache. Startup's whole-table Health aggregates otherwise ran as cold 4 KiB
  random reads: 80 s + 219 s on the shared host, against ~215 MB/s sequential.
- Source refreshes run at most once per source at a time. A refresh still
  pending after **10 minutes** is recorded as failed (and retried once after two
  minutes); a late answer from it is ignored. A whole cycle is abandoned after
  one interval, so a hung upstream can never stop later hourly boundaries. On
  startup, runs a previous process left `running` are marked abandoned.
  `/status` reports the boundary the timer is actually armed for, the latest
  cycle's start/end and the sources currently refreshing.

`npm run check` includes parent-process socket probes during a synthetic SQLite
stall and impossible PoW, bounded admission/deadline/cleanup/crash tests, and
health startup/staleness/error/recovery cases. Test-file concurrency is limited
to two so CPU-heavy render tests do not overwhelm shared CI hosts. The image
smoke in `scripts/availability-runtime-smoke.mjs` runs from the repository root
with `node --import tsx`; use only an isolated Node 22 image, no production
volumes or credentials, and disable external networking. It exercises the exact
`npx tsx src/server.ts` startup, production-only dependencies, worker loading,
loopback HTTP, gzip/binary responses, JSON APIs and MCP using synthetic data.

### Production rollout without a gap

`git pull --ff-only && scripts/deploy.sh` on the host replaces the plain
`docker compose … up -d --build`. For a stack defined elsewhere (for example a
Dokploy compose with a bind-mounted data directory), pass a config file naming
the production container, compose project and files, candidate overlay and
image tag: `scripts/deploy.sky-server.env` with
`docker-compose.candidate-dokploy.yml` is the production example. The plain
command stops the running container before its
replacement has warmed up (~80 s with a cold cache). The script builds while
production serves, then starts one temporary candidate container from the new
image (`docker-compose.candidate.yml`: identical Traefik labels, the same data
volume, `INFOVORE_ROLE=candidate`). The candidate serves reads only. It runs no
refreshes, leaves sync runs alone and starts no ingest service. Traefik
load-balances it with production once its healthcheck reports ready; the script
repeats the same readiness check inside the container. Only then
is production drained and recreated. The new production container is admitted
by the same rule and checked the same way; then the candidate is drained and
removed. Draining makes a container's healthcheck fail (`/tmp/infovore-drain`),
so Docker marks it unhealthy and Traefik stops routing to it **before** it is
stopped. Stopping a container Traefik still routes to cut requests (502s and
hung connections) in the first candidate rollout. Draining fails closed: a
container that cannot be shown to have left Traefik within 180 s is not
stopped, and the script exits with commands to undo the drain or retry. Before starting a candidate,
the script also refuses to run when the new Traefik labels differ from
production's: Traefik drops a router that two containers define differently. If
the script is interrupted after draining production, the candidate keeps
serving until production is recreated. Production is recreated even when the
image is unchanged, because a drained container stays out of Traefik. A
candidate that cannot be created, started or made ready is removed (only the
`infovore-candidate` project is touched) and production is never drained. If the candidate never
gets ready it is removed and production is untouched. If the new production
container does not get ready, the candidate keeps serving and the script prints
the rollback commands (the previous image is tagged `infovore:rollback-<time>`).
The script needs about 1.2 GiB of available memory for the extra web app, and it
serializes on `/tmp/infovore-deploy.lock` (`INFOVORE_DEPLOY_LOCK` moves it; the
tests use their own). While only one backend serves (the
candidate during production's warm-up), the existing 3-second gateway deadline
can still answer an occasional request with an explicit 503, as in steady state.

Every rollout records what visitors saw. From the build until the end, a
background loop requests the public pages in `PROBE_URLS` (default: `/`, `/now`
and `/status` of `PUBLIC_BASE_URL`; the sky-server config lists the public site)
one at a time every `PROBE_INTERVAL` seconds (0.5) with `Accept: text/html`,
then each once more after the rollout. The output ends with
`availability: probes N, non-2xx M` and the first failures (UTC time, path,
status; `000` means no HTTP answer). With `INFOVORE_DEPLOY_LOG` set (sky-server:
`/var/log/infovore-deploy.log`) the same summary is appended there with the
time, commit and exit code; it holds no secrets. Failed probes are reported, not
fatal, unless `PROBE_FAIL_ON_ERROR=1`; `PROBE_ENABLED=0` turns them off.

### Behind a reverse proxy

For TLS + a custom domain via [Traefik](https://traefik.io) (e.g. a
[Dokploy](https://dokploy.com) stack sharing a `dokploy-network`), set `DOMAIN`
in `.env` (and optionally `LEGACY_DOMAIN` for an old domain that now CNAMEs
here, to keep both working during a migration) and add the overlay:

```sh
docker compose -f docker-compose.yml -f docker-compose.traefik.yml up -d --build
```

## Development

```sh
npm install
npm run dev   # http://localhost:3000
npm run check # typecheck + fixture/unit/integration tests
```

### Ingest an event

The endpoint accepts one manually recorded event or `{ "events": [...] }`.
Every event requires a public HTTPS image. A stable `id` lets later edits
(including `upcoming` → `attended`) update the same timeline entry. Free-form
`tags` are optional manual labels, not separate event types or sources. Ticket
QR codes, order numbers, seats, and payment data are not part of the schema.

```sh
curl -X POST https://infovore.example/api/ingest/events \
  -H "Authorization: Bearer $INGEST_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Concert",
    "startAt": "2026-08-01T19:30:00+08:00",
    "image": "https://example.com/concert-poster.webp",
    "tags": ["音樂會"],
    "venue": "Concert Hall",
    "url": "https://kktix.com/events/example",
    "status": "upcoming"
  }'
```

When `url` is a supported public OPENTIX, KKTIX, or Accupass event page, the
ingest service fills missing schema.org/Open Graph metadata. Other public HTTPS
URLs are saved as references without being fetched. It never signs in to a
ticket wallet.

### MCP

Connect a Streamable HTTP MCP client to `https://infovore.example/mcp`.
Available tools are `get_recent_activities`, `search_lifelog`,
`get_current_media`, `get_upcoming_events`, `get_annual_summary`,
`get_health_summary`, `get_dayflow_summary`, and the wallpaper tools below.

#### Wallpaper tools

The owner's wallpaper collection ([afterimage](https://afterimage.skyhong.tw))
is a separate project. These tools only read its public catalog
(`WALLPAPER_CATALOG_URL`, default `https://afterimage.skyhong.tw/api/wallpapers.json`),
cached for 10 minutes and served stale if it is unreachable. Wallpapers never
enter the activity store, timeline, feed or cards.

- `search_wallpapers` — by text, work, emotion (Inside Out set) or device
- `get_wallpapers_for_work` — everything for one work, with an emotion breakdown
- `get_wallpaper_gaps` — recent games, anime, shows, movies and books split into
  those that already have wallpapers and those that do not. Music is matched by
  artist. Titles match a work as a whole-word phrase (so "Persona 5 Royal" finds
  "Persona 5"); titles shorter than 5 characters only match exactly.

## Delivered roadmap

- Separate authenticated ingestion for private/event sources
- Public profile and `/now`
- RSS and paginated/filterable JSON feeds
- MCP Streamable HTTP server for AI agents
- Annual cross-media Wrapped

See [`TODO.md`](TODO.md) for the verified delivery checklist and deliberate
external-authorization boundaries.
