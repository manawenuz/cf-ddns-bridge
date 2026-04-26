# cf-ddns-bridge

Cloudflare Worker that bridges **MikroTik Cloud DDNS → Cloudflare DNS** for IPv6.
It reads the current IPv6 of one or more MikroTik Cloud DDNS hostnames and keeps the matching Cloudflare `AAAA` records in sync on a cron schedule. Multi-site in a single worker.

## Features

- Multi-site: any number of mikrotik → cloudflare mappings via a single `SITES` JSON secret
- Runs on a Cloudflare Cron Trigger (default: every 15 minutes)
- Uses DNS over HTTPS to resolve the MikroTik hostname (no extra deps)
- Manual trigger via HTTP request — returns per-site results and structured logs
- Fully serverless, fits comfortably in the Workers free tier

## Prerequisites

1. Cloudflare account with the target zone(s) on it
2. Node.js + npm
3. One or more MikroTik routers with Cloud DDNS enabled and reachable over IPv6

## Setup

### 1. Install Wrangler

```bash
npm install -g wrangler
```

### 2. Login

```bash
wrangler login
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure secrets

The worker reads three secrets. Set them with `wrangler secret put`:

```bash
# Cloudflare API token with "Zone : DNS : Edit" on the target zone
wrangler secret put CF_API_TOKEN

# Zone ID of the Cloudflare zone that holds the AAAA records
wrangler secret put CF_ZONE_ID

# JSON array of mikrotik → cloudflare mappings (see format below)
wrangler secret put SITES
```

#### `SITES` format

A JSON array of objects, each with a `mikrotik` (source DDNS hostname) and a `cloudflare` (target DNS record name) field:

```json
[
  {"mikrotik": "hostname1.sn.mynetname.net", "cloudflare": "vpn1.example.com"},
  {"mikrotik": "hostname2.sn.mynetname.net", "cloudflare": "vpn2.example.com"}
]
```

When `wrangler secret put SITES` prompts, paste the JSON on a single line. See [`.env.example`](./.env.example) for a template.

#### Where to find the values

- **CF_API_TOKEN** — https://dash.cloudflare.com/profile/api-tokens → *Create Token* → "Edit zone DNS" template, scoped to your zone.
- **CF_ZONE_ID** — Cloudflare dashboard → your domain → right sidebar → *Zone ID*.
- **mikrotik hostname** — On the router: `/ip cloud print` (the `dns-name` field). Make sure IPv6 is enabled in `/ip cloud`.
- **cloudflare record name** — Whatever FQDN you want to point at the router (e.g. `vpn1.example.com`). The worker will create the `AAAA` record if it doesn't exist.

### 5. Deploy

```bash
npm run deploy
```

The cron trigger starts firing immediately on the schedule defined in `wrangler.toml`.

## Usage

### Automatic

The cron trigger in `wrangler.toml` fires every 15 minutes by default and updates every site in `SITES`.

### Manual trigger

Hit the worker URL to force an update and see per-site results:

```bash
curl https://ipv6-ddns-updater.<your-subdomain>.workers.dev
```

Example response:

```json
{
  "success": true,
  "totalSites": 2,
  "successCount": 2,
  "duration": 812,
  "results": [
    {
      "mikrotik": "hostname1.sn.mynetname.net",
      "cloudflare": "vpn1.example.com",
      "success": true,
      "action": "no_change",
      "ipv6": "2001:db8::1",
      "log": [ /* structured log entries */ ]
    },
    {
      "mikrotik": "hostname2.sn.mynetname.net",
      "cloudflare": "vpn2.example.com",
      "success": true,
      "action": "updated",
      "oldIp": "2001:db8::a",
      "newIp": "2001:db8::b",
      "log": [ /* ... */ ]
    }
  ]
}
```

`action` values: `created` (record didn't exist), `updated` (IP changed), `no_change` (already current).

### Logs

```bash
npm run tail
```

Or in the dashboard: *Workers & Pages → your worker → Logs*.

## Customization

### Cron schedule

Edit `wrangler.toml`:

```toml
[triggers]
crons = ["*/15 * * * *"]   # default: every 15 minutes
# crons = ["*/5 * * * *"]  # every 5 minutes
# crons = ["0 * * * *"]    # hourly
```

Then `npm run deploy`.

### DNS TTL

Edit `src/index.js` — the `ttl` field on the create/update payloads (default `120` seconds).

### Add or remove sites

Re-run `wrangler secret put SITES` with the new JSON. No code change or redeploy needed.

## Development

Local dev server:

```bash
npm run dev
```

For local runs, secrets can be supplied via a `.dev.vars` file (gitignored) instead of `wrangler secret put`.

## Troubleshooting

**Worker not firing**
```bash
wrangler deployments list
```
Verify in the dashboard: *Workers & Pages → your worker → Triggers*.

**`Missing required environment variables`**
All three secrets must be set:
```bash
wrangler secret list
```
You should see `CF_API_TOKEN`, `CF_ZONE_ID`, `SITES`.

**`Invalid SITES JSON format`**
The `SITES` secret must parse as a JSON array. Validate with `jq` before pasting:
```bash
echo '[{"mikrotik":"...","cloudflare":"..."}]' | jq .
```

**`Failed to resolve IPv6 address`**
The mikrotik hostname has no `AAAA` record at the moment. Confirm IPv6 is up on the router and DDNS is publishing it:
```bash
dig AAAA +short hostname1.sn.mynetname.net
```

**Cloudflare API errors**
- Token must have `Zone : DNS : Edit` on the target zone
- `CF_ZONE_ID` must match the zone that contains the `cloudflare` record names in `SITES`
- All `cloudflare` record names in `SITES` must belong to that single zone (the worker uses one zone ID for every site)

## How it works

1. Cron trigger (or HTTP request) invokes the worker
2. For each entry in `SITES`:
   1. Resolves the `mikrotik` hostname via Cloudflare DNS-over-HTTPS (`AAAA`)
   2. Fetches the matching `cloudflare` record from the Cloudflare API
   3. Creates it if missing, updates it if the IP changed, otherwise no-ops
3. Returns aggregated per-site results and structured logs

## Security

- Secrets live in Cloudflare's encrypted secret store; nothing sensitive is checked into the repo
- `.env` and `.dev.vars` are gitignored — only `.env.example` is tracked
- DNS-over-HTTPS and the Cloudflare API are both TLS

## MikroTik WireGuard usage

Once a site is in sync, point WireGuard peers at the Cloudflare name instead of the mikrotik DDNS one:

```routeros
/interface/wireguard/peers
set [find name="peer-name"] endpoint-address=vpn1.example.com endpoint-port=51820
```

The peer resolves to whatever IPv6 the worker last wrote.

## License

MIT
