# infovore — project defaults

## Workflow default (Sky's standing preference)

After completing any implementation task: run `npm run check`, then **commit,
push to `main`, and deploy to production — without asking first**. Report the
verification results (tests + a spot-check of the live site) when done.

- Stage files explicitly; never commit `.DS_Store` or scratch files.
- Commit messages: short imperative subject matching the existing history.
- When a change touches `android/`, bump `versionCode`/`versionName` and run
  `scripts/release-android.sh` after pushing: installed apps offer GitHub
  releases as in-app updates (see android/README.md, "In-app updates").

## Deploy

Pushing to `main` does **not** auto-deploy (CI only runs checks). Production
(https://infovore.skyhong.tw) runs in a Dokploy Compose stack. Set
`INFOVORE_SSH_TARGET` to the production SSH alias in your local shell.
Keep private addresses and credential locations out of the repository.

- The deployment config in `scripts/deploy.sky-server.env` identifies the
  Compose project, files and production image. Keep the tag in Dokploy in sync.
- The service environment is root-only (mode 600). Keep the canonical file
  outside the deployment checkout and link it from the Compose project so
  redeploying preserves it. Never print values or commit credentials.
- Dayflow uses the dedicated `infovore` client key. Configure
  `DAYFLOW_AI_BASE_URL` with the private gateway ingress URL including `/v1`
  and `DAYFLOW_AI_MODEL=sky-quality`. Keep gateway engines off the app host.
- The database is bind-mounted at `/data/infovore.sqlite`. Before a migration,
  use `node:sqlite` inside the container to run
  `VACUUM INTO '/data/infovore-pre-<change>-<UTC ts>.sqlite'`.

Connect from the local shell.

```sh
ssh "${INFOVORE_SSH_TARGET:?Set the production SSH target}"
```

On the remote host, set `INFOVORE_CHECKOUT` to the absolute checkout path
from the operator's deployment configuration. Run the gapless rollout there.

```sh
cd "${INFOVORE_CHECKOUT:?Set the production checkout path}" &&
  git pull --ff-only &&
  sudo -n scripts/deploy.sh scripts/deploy.sky-server.env
```

The rollout builds `:production`, keeps the previous image as
`blog-svc-infovore:rollback-<ts>` and serves from a ready candidate while
production is recreated. See “Production rollout without a gap” in the README.

If it refuses (production unhealthy, low memory, Traefik labels changed), fall
back to the plain recreate, which has a ~1 min cold warm-up gap.
Build with `docker build -t blog-svc-infovore:production .`, then run
`sudo -n docker compose` with `-p` and the project from `INFOVORE_COMPOSE_PROJECT`,
the `-f` arguments from `INFOVORE_COMPOSE_FILES`, and finally `up -d`.
Prune old `rollback-*` tags once a deploy has proven stable.

Verify after deploying: `curl https://infovore.skyhong.tw/healthz` should be
`healthy`, and spot-check whatever pages the change touched. Schema migrations
run automatically on boot.
