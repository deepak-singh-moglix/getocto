# Deploying OCTO to a server (EC2, Lightsail or any Ubuntu VPS)

OCTO is one Node process: the website, admin portal, owner portal and WhatsApp backend all run on port 3000.
The database is MongoDB Atlas (already in the cloud). On the server we only need Node, the code, a `.env`,
and Caddy in front for HTTPS (WhatsApp webhooks and logins need `https://`).

```
Internet ──443──▶ Caddy (free HTTPS) ──▶ OCTO :3000 ──▶ MongoDB Atlas
                                        └─▶ media: server disk (data/media) or S3 (photos, voice notes, bills)
```

**What you need before starting:** an AWS account, a domain you can edit DNS for (e.g. `octo.example.in`),
and access to the GitHub repo and the Atlas project. About 45 minutes.

---

## Part A: AWS console

### 1. Pick the Mumbai region
Top-right region menu → **Asia Pacific (Mumbai) ap-south-1**. Closest to your users.

### 2. Launch the instance
EC2 → **Launch instance**:

| Setting | Value |
|---|---|
| Name | `octo-prod` |
| OS image | **Ubuntu Server 24.04 LTS**, architecture **64-bit (Arm)** |
| Instance type | **t4g.small** (2 vCPU, 2 GB). Don't go below 2 GB: the build and photo processing need it. |
| Key pair | **Create new key pair** → `octo-prod`, type ED25519, `.pem`. Save the file; you can't download it again. |
| Network → Security group | Create one named `octo-web` with 3 rules: **SSH 22 from My IP**, **HTTP 80 from Anywhere**, **HTTPS 443 from Anywhere**. Don't open 3000. |
| Storage | **20 GiB gp3** |

Click **Launch instance**.

### 3. Give it a fixed IP
EC2 → **Elastic IPs** → **Allocate Elastic IP address** → Allocate. Then **Actions → Associate** → pick `octo-prod`.
Note this IP; below it's called `SERVER_IP`. (Without this, the IP changes when the machine restarts.)

### 4. Let the server reach the database
MongoDB Atlas → your project → **Network Access** → **Add IP Address** → `SERVER_IP` → Confirm.

> If your laptop and production use the same Atlas cluster, use a separate database name for production
> in `MONGO_URI` (e.g. `/octo_prod`) so test data and real customer data never mix.

### 5. Point your domain at the server
At your domain registrar / DNS provider add:

| Type | Name | Value |
|---|---|---|
| A | `octo` (or `@` for the bare domain) | `SERVER_IP` |
| A | `www.octo` (optional) | `SERVER_IP` |

Check it from your laptop (may take a few minutes):

```bash
dig +short octo.example.in
```

It should print `SERVER_IP`.

---

## Part B: on the server

### 6. Connect
On your laptop:

```bash
chmod 400 ~/Downloads/octo-prod.pem
```

```bash
ssh -i ~/Downloads/octo-prod.pem ubuntu@SERVER_IP
```

Everything below runs on the server unless it says "laptop".

### 7. Let the server read the GitHub repo (deploy key)

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 -C octo-prod
```

```bash
cat ~/.ssh/id_ed25519.pub
```

GitHub → repo **getocto** → **Settings → Deploy keys → Add deploy key** → title `octo-prod`, paste the line,
leave **Allow write access** unticked → Add. This key can only read this one repo.

### 8. Check GitHub access

```bash
ssh -T git@github.com
```

Type `yes` once. It should say you've successfully authenticated.

### 9. Get the code and run the setup

```bash
sudo mkdir -p /opt/octo && sudo chown ubuntu:ubuntu /opt/octo
```

```bash
git clone git@github.com:deepak-singh-moglix/getocto.git /opt/octo
```

```bash
bash /opt/octo/deploy/server-setup.sh
```

This sets India time, adds 2 GB swap, installs Node 24, git and Caddy. Read the script first if you like:
it's short.

### 10. Create the production `.env`
Easiest: copy your local `.env` from your **laptop**, then edit it on the server.

On the laptop, from the OCTO folder:

```bash
scp -i ~/Downloads/octo-prod.pem .env ubuntu@SERVER_IP:/opt/octo/.env
```

On the server:

```bash
chmod 600 /opt/octo/.env && nano /opt/octo/.env
```

Change these for production:

| Key | Production value |
|---|---|
| `PUBLIC_URL` | `https://octo.example.in` (your domain, no trailing slash) |
| `AUTH_SECRET` | a new random value: run `openssl rand -hex 32` and paste the output |
| `ADMIN_PASSWORD` | a new, long password, different from your laptop's |
| `MONGO_URI` | the production database (see step 4 note) |
| `DEFAULT_CHANNEL` | `whatsapp` once the WhatsApp number is live (keep `web` until then) |
| `SCHEDULER_ENABLED` | `true` (6 PM / 7 PM reminders run here, and only here) |

> **Only one machine may run the scheduler against a database.** If your laptop also points at the
> production database, set `SCHEDULER_ENABLED=false` on the laptop, or owners get every reminder twice.

Save with `Ctrl+O`, Enter, `Ctrl+X`.

### 11. Build

```bash
cd /opt/octo && npm ci --no-audit --no-fund && npm run build
```

Takes a few minutes the first time.

### 12. Run OCTO as a service (starts on boot, restarts on crash)

```bash
sudo cp /opt/octo/deploy/octo.service /etc/systemd/system/octo.service
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now octo
```

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/
```

`200` means it's running. If not: `sudo journalctl -u octo -n 50 --no-pager`.

### 13. Turn on HTTPS
Put your domain in place of `octo.example.in` in this command and run it:

```bash
sed 's/octo.example.in/octo.example.in/g' /opt/octo/deploy/Caddyfile | sudo tee /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

(The first `octo.example.in` stays as is; change only the second one. If you didn't add the `www` DNS
record, remove the `www` block from `/etc/caddy/Caddyfile` with `sudo nano` and reload.)

Open `https://octo.example.in` in your browser. Caddy fetches the certificate on the first visit (a few
seconds) and renews it by itself.

### 14. Check everything

- `https://octo.example.in`: website
- `https://octo.example.in/admin`: admin login with the new password
- WhatsApp "dashboard" → the link should start with your domain and open the owner portal
- Phone: open the site on your phone (all screens are responsive)

### 15. Point WhatsApp at the server (when the Meta number is live)
Meta developer app → **WhatsApp → Configuration → Webhook → Edit**:
- Callback URL: `https://octo.example.in/api/whatsapp/webhook`
- Verify token: the `WA_VERIFY_TOKEN` value from your `.env`

Click **Verify and save**, then subscribe to **messages**.

---

## Everyday use

**Deploy a new version** (after you push to `main`):

```bash
ssh -i ~/Downloads/octo-prod.pem ubuntu@SERVER_IP 'bash /opt/octo/deploy/update.sh'
```

**Logs** are in `/var/log/getocto` (Winston, one file per day, older days compressed to `.gz`):

| File | What's in it | Kept |
|---|---|---|
| `access.log` | one line per request: time, method, URL, status, ms, IP, browser | 30 days |
| `app.log` | everything the app reports (startup, AI engine, scheduler, WhatsApp) | 30 days |
| `error.log` | warnings and errors only, with stack traces | 90 days |

`access.log`, `app.log` and `error.log` always point at today's file; older days look like
`access-2026-12-11.log.gz`. Login links, khata links and tokens are replaced by `[redacted]`.

```bash
tail -f /var/log/getocto/access.log
```

```bash
tail -f /var/log/getocto/error.log
```

```bash
zcat /var/log/getocto/access-2026-12-11.log.gz | grep '"status":500'
```

The service's console output is also in the system journal: `sudo journalctl -u octo -f`.

**Restart:**

```bash
sudo systemctl restart octo
```

## Backups

- **Database:** Atlas backs up the cluster (check **Backup** in Atlas; the free tier has no backups, so
  move to a paid tier before you have real customers).
- **Photos, voice notes and bills** go to S3 once you follow "Media in S3" below (until then they are on
  the server disk in `/opt/octo/data/media`). Daily disk snapshots are still worth having for the server
  itself: EC2 → **Lifecycle Manager → Create lifecycle policy** → EBS snapshot policy, target the
  `octo-prod` volume, every 24 hours, keep 7. Costs a few rupees a month.

## Media in S3

Chat files (photos, voice notes, PDFs) can live in an S3 bucket instead of the server disk: they survive
the server, never fill its disk, and cost about $0.025 per GB a month in Mumbai. OCTO streams them from
S3 through its own API, so the bucket stays private and the "who may open this file" checks still apply.
The server gets access through an IAM role, so no AWS keys go in `.env`.

**1. Bucket** (S3 → Create bucket)
- Name: something unique, e.g. `getocto-media-prod`. Region: **Asia Pacific (Mumbai) ap-south-1**.
- Object Ownership: ACLs disabled. **Block all public access: on** (leave it ticked).
- Bucket Versioning: **Enable** (a deleted or overwritten file can be recovered).
- Default encryption: SSE-S3 (the default). Create.

**2. Permission for the server** (IAM → Roles → Create role)
- Trusted entity: AWS service → **EC2**. Next, skip the policy list, name it `octo-ec2`, create.
- Open the role → Add permissions → **Create inline policy** → JSON (put your bucket name in):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"], "Resource": "arn:aws:s3:::getocto-media-prod/media/*" },
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::getocto-media-prod" }
  ]
}
```

  Name it `octo-media`. No delete permission: OCTO never deletes files, so a bug can't either.
- EC2 → Instances → octo-001 → Actions → Security → **Modify IAM role** → `octo-ec2` → Update.

**3. Turn it on** (on the server)

```bash
cat >> /opt/octo/.env <<'EOF2'
MEDIA_STORAGE=s3
MEDIA_S3_BUCKET=getocto-media-prod
MEDIA_S3_PREFIX=media/
MEDIA_S3_REGION=ap-south-1
EOF2
bash /opt/octo/deploy/update.sh
grep "Media storage" /var/log/getocto/app.log | tail -1     # → Media storage: s3://getocto-media-prod/media/
```

**4. Copy the files already on disk** (safe to run twice; skips what is already there)

```bash
cd /opt/octo && node apps/api/scripts/media-to-s3.mjs --dry-run && node apps/api/scripts/media-to-s3.mjs
```

Until a file is copied, OCTO still reads it from disk, so nothing breaks in between. Once the copy reports
`failed 0` and photos open in the portal, you can free the disk: `rm -r /opt/octo/data/media`.

## Security checklist

- Port 22 open only to your IP (update the security group if your IP changes).
- `.env` is `chmod 600` and never committed (it's in `.gitignore`).
- Automatic security updates: `sudo dpkg-reconfigure -plow unattended-upgrades` → Yes.
- Billing alarm: AWS **Billing → Budgets → Create budget**, e.g. $20/month, email alert.
