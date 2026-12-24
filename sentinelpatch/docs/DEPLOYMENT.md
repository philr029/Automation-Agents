# Deployment and rollback

The Azure templates compile and pass Bicep's checks. They have **not** been deployed, because that needs a subscription and costs money. Do a first deployment to a test resource group.

They create: Container Apps (web app, migrate job, scheduled job), a private PostgreSQL 16 server, Key Vault, a managed identity, a virtual network and Log Analytics.

## 1. Prepare

```
az group create -n sentinelpatch-test -l uksouth
az acr create -n YOURREGISTRY -g sentinelpatch-test --sku Basic --admin-enabled false
az acr build -r YOURREGISTRY -t sentinelpatch-web:0.1.0 sentinelpatch/web
```

Make the secrets once, on a trusted machine, and keep a copy in your password manager:

```
cd sentinelpatch/web && SETUP_FILE=/secure/place/env npm run setup
```

Set `APP_SECRET`, `AGENT_CA_KEY` and `AGENT_CA_CERT` in your shell from that file. Make two long random passwords for `DB_OWNER_PASSWORD` and `DB_APP_PASSWORD`.

## 2. Deploy

```
cd sentinelpatch/infra/azure
cp main.example.bicepparam main.bicepparam     # then edit the names
az deployment group what-if -g sentinelpatch-test -p main.bicepparam
az deployment group create  -g sentinelpatch-test -p main.bicepparam
az containerapp job start -g sentinelpatch-test -n sentinel-migrate
```

Wait for the migrate job to finish before anyone uses the app. Then:

```
curl https://YOUR-ADDRESS/api/health
az containerapp job start -g sentinelpatch-test -n sentinel-jobs     # loads the advisories
```

Create the first organisation by running `node scripts/create-org.mjs "Name" person@example.com` in the web container (`az containerapp exec`). Add `--provider` for an IT provider.

For your own domain, add it to the container app, then set `appUrl` and deploy again. If you use Entra ID, register the `entraRedirect` output as the redirect address.

## 3. Publish the agent

On the machine that holds the release key:

```
cd sentinelpatch/agent
go run ./cmd/sentinelpatch-release keygen /secure/place/release      # first time only
build/release.sh 0.1.0 /secure/place/release
```

Copy `dist/*` to `web/public/downloads/` before building the image. Never put the private key there.

## Update

1. Build an image with a new tag.
2. Run the migrate job with that image. Migrations only add things that the running version ignores.
3. Set `image` to the new tag and deploy. The previous version stays available.

## Rollback

**Web app.** List the versions and send people to the last good one:

```
az containerapp revision list -g RG -n sentinel-web -o table
az containerapp ingress traffic set -g RG -n sentinel-web --revision-weight GOOD_REVISION=100
```

After fixing the fault, return traffic to the newest version with `--revision-weight latest=100`.

**Database.** Migrations are not reversed. Write a new one that corrects the fault. If data is damaged, restore to a new server and compare before switching:

```
az postgres flexible-server restore -g RG -n NEW_NAME --source-server OLD_NAME --restore-time 2026-01-31T09:00:00Z
```

Backups are kept for 30 days. Practise this before launch.

**Agent.** Agents refuse older versions. Publish a higher version number that contains the older code.

## Watch

- `/api/health` checks the database.
- **Advisory sources** in the app shows when each source last worked.
- Set alerts for failed jobs, failed health checks and database storage above 80%.

## Behind a company proxy

If the service reaches the internet through a proxy, set `HTTPS_PROXY` and `NODE_USE_ENV_PROXY=1` for the web app and the jobs. Without the second setting Node ignores the proxy and the advisory feeds fail.
