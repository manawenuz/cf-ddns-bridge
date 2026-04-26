# Cloudflare Worker - IPv6 DDNS Updater

Serverless solution that runs on Cloudflare Workers with Cron Triggers to automatically update your Cloudflare DNS with IPv6 addresses from MikroTik Cloud DDNS.

## Features

- Runs every 5 minutes automatically via Cloudflare Cron Triggers
- Uses DNS over HTTPS (no external dependencies)
- Completely serverless (no server to maintain)
- Free tier: 100,000 requests/day (more than enough)
- Can be manually triggered via HTTP request
- Detailed logging for debugging

## Prerequisites

1. Cloudflare account (free tier works)
2. Node.js and npm installed
3. Domain managed by Cloudflare

## Setup

### 1. Install Wrangler CLI

```bash
npm install -g wrangler
```

### 2. Login to Cloudflare

```bash
wrangler login
```

This will open a browser window to authenticate.

### 3. Install Dependencies

```bash
cd cloudflare-worker
npm install
```

### 4. Configure Environment Variables

Set your secrets (these are encrypted and stored securely):

```bash
# Your Cloudflare API Token (with DNS edit permissions)
wrangler secret put CF_API_TOKEN

# Your MikroTik Cloud DDNS hostname
wrangler secret put MIKROTIK_DDNS

# Your Cloudflare Zone ID
wrangler secret put CF_ZONE_ID

# The DNS record name you want to update (e.g., vpn.example.com)
wrangler secret put CF_RECORD_NAME
```

When prompted, enter each value.

#### Getting Your Values:

**CF_API_TOKEN:**
1. Go to https://dash.cloudflare.com/profile/api-tokens
2. Create Token → Use "Edit zone DNS" template
3. Permissions: Zone > DNS > Edit
4. Zone Resources: Include > Specific zone > [Your domain]

**CF_ZONE_ID:**
1. Go to Cloudflare dashboard
2. Select your domain
3. Copy "Zone ID" from the right sidebar

**MIKROTIK_DDNS:**
- Your MikroTik Cloud DDNS hostname (e.g., `mynetname.net`)

**CF_RECORD_NAME:**
- Full DNS name to create/update (e.g., `vpn.example.com`)

### 5. Deploy

```bash
npm run deploy
```

That's it! The worker is now deployed and will run every 5 minutes.

## Usage

### Automatic Execution

The worker runs automatically every 5 minutes via Cron Trigger. No action needed.

### Manual Trigger

You can manually trigger the worker by visiting its URL:

```bash
# Get your worker URL after deployment
curl https://ipv6-ddns-updater.YOUR_SUBDOMAIN.workers.dev
```

Response example:
```json
{
  "success": true,
  "action": "updated",
  "oldIp": "2001:db8::1",
  "newIp": "2001:db8::2",
  "duration": 1234,
  "log": [
    {
      "timestamp": "2026-03-04T10:30:00.000Z",
      "level": "INFO",
      "message": "Querying IPv6 address from mynetname.net..."
    }
  ]
}
```

### View Logs

Watch real-time logs:

```bash
npm run tail
```

Or view logs in Cloudflare dashboard:
1. Go to Workers & Pages
2. Select your worker
3. Click "Logs" tab

## Monitoring

### Check Cron Trigger Status

```bash
wrangler deployments list
```

### View Execution History

In Cloudflare dashboard:
1. Workers & Pages → Your worker
2. Metrics tab shows execution count, errors, duration

### Set Up Alerts (Optional)

You can set up Cloudflare notifications for worker failures:
1. Notifications → Add
2. Select "Workers" event type
3. Configure email/webhook

## Customization

### Change Cron Schedule

Edit `wrangler.toml`:

```toml
# Every 5 minutes (default)
crons = ["*/5 * * * *"]

# Every 10 minutes
crons = ["*/10 * * * *"]

# Every hour
crons = ["0 * * * *"]

# Every 30 minutes
crons = ["*/30 * * * *"]
```

Then redeploy:
```bash
npm run deploy
```

### Change DNS TTL

Edit `src/index.js` and change `ttl: 120` to your desired value (in seconds).

## Troubleshooting

### Worker not executing

Check cron trigger status:
```bash
wrangler deployments list
```

Verify in dashboard: Workers & Pages → Your worker → Triggers tab

### DNS not updating

1. Check logs: `npm run tail`
2. Manually trigger: `curl https://your-worker.workers.dev`
3. Verify secrets are set: `wrangler secret list`

### "Missing required environment variables"

Set all secrets:
```bash
wrangler secret put CF_API_TOKEN
wrangler secret put MIKROTIK_DDNS
wrangler secret put CF_ZONE_ID
wrangler secret put CF_RECORD_NAME
```

### "Failed to resolve IPv6 address"

Test DNS resolution:
```bash
dig AAAA +short mynetname.net
```

Ensure MikroTik Cloud DDNS is working and has IPv6 enabled.

### Cloudflare API errors

- Verify API token has correct permissions
- Check Zone ID is correct
- Ensure token hasn't expired

## Cost

Cloudflare Workers Free Tier:
- 100,000 requests/day
- 10ms CPU time per request

Running every 5 minutes = 288 executions/day

This is well within the free tier. You won't be charged anything.

## Development

### Local Testing

```bash
npm run dev
```

This starts a local development server. Visit http://localhost:8787 to test.

### Update Worker

After making changes:
```bash
npm run deploy
```

### Delete Worker

```bash
wrangler delete
```

## How It Works

1. Cron trigger fires every 5 minutes
2. Worker queries IPv6 from MikroTik DDNS using DNS over HTTPS
3. Worker fetches current Cloudflare DNS record
4. If IPv6 changed, worker updates Cloudflare DNS
5. Logs are sent to Cloudflare dashboard

## Security

- API tokens are stored as encrypted secrets
- Worker runs in Cloudflare's secure environment
- No credentials in code or version control
- DNS queries use HTTPS

## MikroTik WireGuard Configuration

Once deployed, update your WireGuard peer to use the Cloudflare DNS name:

```routeros
/interface/wireguard/peers
set [find name="peer-name"] endpoint-address=vpn.example.com endpoint-port=51820
```

The peer will now resolve to the IPv6 address maintained by the worker.
