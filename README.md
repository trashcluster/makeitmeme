# MakeItMeme — Telegram Mini App

A self-hosted **Make it Meme** lookalike built as a **Telegram Mini App**, **Telegram Bot**, and **Web Admin Dashboard** packaged in a single Node.js 22 + TypeScript service for Kubernetes.

## Features

- **Telegram Bot (long-polling via grammY)**:
  - Creates new party sessions (`/newparty` or inline button) with temporary 6-character join codes and WebApp launch + invite buttons.
  - Handles `/start join_<CODE>` deep links from invited players.
  - Lists and re-sends past party scoreboards and photo albums (`/history`).
  - Automatically delivers the final **scoreboard + rendered meme photo album** (chunked into `sendMediaGroup` batches of up to 10, falling back to `sendPhoto` for 1-photo chunks) to every player when a party finishes.
  - Parties can **only** be created from inside Telegram on the bot interface.
- **Temporary Join Codes & 5-Minute Empty Auto-Deletion**:
  - Sessions that stay empty (`0` connected players) for more than 5 minutes are automatically deleted from memory and SQLite.
  - Finished sessions expire their join code and archive the scoreboard + rendered JPEGs.
- **Gamemodes**:
  - **Normal**: random SFW template per player (up to 2 swaps), competitive voting (+100 / 0 / -50) + 1× Meme Buddy (+150).
  - **Same Meme**: everyone captions the same template each round (no swaps).
  - **Topics**: shared SFW topic prompt per round + random templates.
  - **Relaxed**: casual non-competitive mode with live emoji reactions (`😂 🔥 💀 👏 ❤️`) and reaction awards.
- **SFW Template Library & Server-Side Renderer**:
  - 42 curated family-friendly classic templates bundled under `seed/templates/` + 60 SFW topics + toggleable profanity filter (62 baseline words).
  - Server-side JPEG rendering via `@napi-rs/canvas` and bundled `Anton-Regular.ttf`.
- **Admin Dashboard (`https://makeitmeme.iab.lu/admin`)**:
  - Password-protected (`ADMIN_PASSWORD`).
  - Overview & live Telegram bot connection status.
  - Memes manager with upload, toggle, delete, reseed, and interactive **drag-and-resize Caption Box Editor**.
  - Active & archived sessions manager with live empty-deletion countdown, inspect album modal, force finish, re-send album via bot, and delete.
  - SFW topics CRUD & profanity filter settings.

## Local Development

```bash
npm install
npm run build
npm test
PORT=3000 DATA_DIR=./data ADMIN_PASSWORD=changeme npm start
```

## Kubernetes Deployment (`makeitmeme` namespace)

1. Push to `master` — GitHub Actions builds and publishes `ghcr.io/trashcluster/makeitmeme:latest` (`linux/amd64`).
2. Create the namespace and `makeitmeme-secrets` Secret:
   - `TELEGRAM_BOT_TOKEN`: token from `@BotFather` (`/newbot`)
   - `ADMIN_PASSWORD`: password for `https://makeitmeme.iab.lu/admin`
   - `SESSION_SECRET`: 64-hex random string for signed admin cookies
3. Apply the manifests in `k8s/` (`00-namespace.yaml`, `01-pvc.yaml`, `02-configmap.yaml`, `04-deployment.yaml`, `05-service.yaml`, `06-ingress.yaml`).

To add or update your `@BotFather` token later in Rancher:
`rancher.iab.lu` → `local` → **Storage** → **Secrets** → `makeitmeme` → `makeitmeme-secrets` → **Edit** → set `TELEGRAM_BOT_TOKEN` → **Workloads** → **Deployments** → `makeitmeme` → **Redeploy**.
