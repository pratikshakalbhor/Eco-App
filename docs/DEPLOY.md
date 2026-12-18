# Production Deployment Guide

This guide documents the production deployment for EcoChain on **Sepolia** (`chainId: 11155111`):

| Layer | Host | Production URL |
| --- | --- | --- |
| Frontend (Vite + React SPA) | Vercel | `https://ecoapp-chi.vercel.app` |
| Backend (Go + Gin API) | Render | `https://eco-app-1.onrender.com` |
| Database (PostgreSQL 16) | Supabase | Session pooler host on port `5432` |
| Blockchain (Testnet) | Ethereum Sepolia | RPC (`chainId: 11155111`) |

> [!WARNING]
> **Render Free-Tier Cold Starts:** Render free web services spin down after inactivity. The first request after an idle period (including initial page load `/api/auth/me` or `GET /api/auth/nonce`) can take **30 to 60 seconds** while the backend starts. Do not treat the initial delay as an outage; Configure Render's health check to `/healthz`.

---

## Rotate Any Exposed Secrets First

> [!CAUTION]
> Before opening the deployed application to real users or testers, **rotate every secret that was ever pasted into a chat, issue, commit history, screenshot, or log**:
>
> - **`JWT_SECRET`** — Generate a new 64+ hex secret (`openssl rand -hex 32`) in Render and redeploy. Existing user cookies automatically become invalid and users simply sign in again.
> - **`PINATA_JWT` / `PINATA_API_KEY` / `PINATA_SECRET_KEY`** — Revoke the old API key in the Pinata dashboard, create a new scoped key, and update Render.
> - **`DB_PASSWORD`** — Reset the database password in Supabase (`Project Settings -> Database`) and update `DB_PASSWORD` in Render immediately.
> - **Any wallet `PRIVATE_KEY`** — If a deployer or admin key was ever shared outside local signing, rotate `ADMIN` / `VERIFIER` / `PAUSER` / `FREEZER` on-chain and stop using the exposed address.

---

## 1. Sepolia Contract Addresses (Public)

From [`blockchain/deployments/sepolia.json`](../blockchain/deployments/sepolia.json) (`chainId: 11155111`):

| Contract | Address | Used In |
| --- | --- | --- |
| `EcoToken` | `0xA28D03cB6e7360815C4bF44bD31f2e69D4645E8d` | Backend (`ECO_TOKEN`), Frontend (`VITE_ECO_TOKEN`) |
| `EcoChainTree` | `0x693B6876782322f4eEA9e18674FC13b2A50a4A32` | Backend (`ECO_CHAIN_TREE`), Frontend (`VITE_ECO_CHAIN_TREE`) |
| `ReplantationRegistry` | `0xE83Ee110B13feAFE3220e9C58E3EFa45c2567909` | Frontend (`VITE_REPLANTATION_REGISTRY`) |

Contract addresses are public on-chain identifiers, **not secrets**.

---

## 2. Database Setup (Supabase PostgreSQL)

1. In Supabase, open **Connect -> Connection pooling**.
2. Choose **Session pooler** (`aws-0-<region>.pooler.supabase.com`) on **port `5432`** (do **not** use the transaction pooler on port `6543`, and do not use the direct IPv6-only host from Render).
3. Copy the session pooler connection fields into Render (`DB_HOST`, `DB_USER=postgres.<project-ref>`, `DB_PASSWORD`, `DB_NAME=postgres`, `DB_PORT=5432`, `DB_SSLMODE=require`).
4. Ensure `ALLOW_SQLITE_FALLBACK=false` (or unset) in production so the server refuses to start rather than silently falling back to SQLite.

---

## 3. Backend Setup (Render)

1. Create a **Web Service** connected to the repository:
   - **Root Directory:** `Backend/api-server`
   - **Build Command:** `go build -o server .`
   - **Start Command:** `./server`
   - **Health Check Path:** `/healthz` (`GET` and `HEAD /healthz` return `200 {"status":"ok"}` with no database query, no auth, and no rate limit)
2. Set `GIN_MODE=release` so Gin runs in production mode and suppresses `[GIN-debug]` route-listing output.
3. Configure cross-site cookie and SIWE settings carefully:
   - Because Vercel (`https://ecoapp-chi.vercel.app`) and Render (`https://eco-app-1.onrender.com`) are on **different sites**, browsers require **`COOKIE_SAMESITE=None`** paired with **`COOKIE_SECURE=true`**.
   - The backend enforces this at startup: if `COOKIE_SAMESITE=None` and `COOKIE_SECURE` is not `"true"`, startup fails with `log.Fatal`.
   - Keep `CORS_ORIGINS=https://ecoapp-chi.vercel.app` (no `localhost`, no `*`). If `CORS_ORIGINS` includes `localhost` while `COOKIE_SECURE=true`, the backend prints a startup warning.
   - `SIWE_DOMAIN` on Render **must match** `VITE_SIWE_DOMAIN` on Vercel (`ecoapp-chi.vercel.app`). Set `SIWE_URI=https://ecoapp-chi.vercel.app` (the frontend origin signed in MetaMask).

---

## 4. Frontend Setup (Vercel)

1. Import the repository in Vercel with:
   - **Root Directory:** `TreeClient`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
2. [`TreeClient/vercel.json`](../TreeClient/vercel.json) rewrites every non-file route (such as `/dashboard`, `/profile`, `/verification`) to `/index.html` while keeping `/api/*`, `/assets/*`, and file paths with extensions untouched so page refreshes work without 404s.
3. Add the `VITE_*` environment variables listed below in Vercel (**Project Settings -> Environment Variables**) and trigger a redeploy whenever any `VITE_*` value changes (Vite inlines them at build time).

---

## 5. Environment Variables Reference

> Never place backend secrets (`JWT_SECRET`, `DB_PASSWORD`, `PINATA_*`) in Vercel or any `VITE_*` variable.

### Render (Backend)

| Variable | Secret? | Render Example Format | Local Dev Format | Notes |
| --- | --- | --- | --- | --- |
| `GIN_MODE` | No | `release` | `debug` (or unset) | Runs Gin in release mode; omits debug route listing |
| `PORT` | No | `10000` (injected by Render) | `8080` | HTTP listen port |
| `JWT_SECRET` | **Yes** | `<64-char-random-hex>` | `<32+-char-random-hex>` | Min 32 chars; server refuses to start otherwise |
| `DB_HOST` | No | `aws-0-<region>.pooler.supabase.com` | `localhost` | Supabase **Session pooler** host |
| `DB_PORT` | No | `5432` | `5432` | Use Session pooler port `5432`, **not** `6543` |
| `DB_USER` | No | `postgres.<project-ref>` | `ecochain` | Supabase pooler username includes project ref |
| `DB_PASSWORD` | **Yes** | `<strong-db-password>` | `<local-db-password>` | Never log or commit |
| `DB_NAME` | No | `postgres` | `ecochain` | Target database name |
| `DB_SSLMODE` | No | `require` | `disable` | Required for Supabase |
| `ALLOW_SQLITE_FALLBACK` | No | `false` | `true` (optional dev-only) | Never enable in production |
| `SIWE_DOMAIN` | No | `ecoapp-chi.vercel.app` | `localhost` | **Must match** frontend `VITE_SIWE_DOMAIN` |
| `SIWE_URI` | No | `https://ecoapp-chi.vercel.app` | `http://localhost:5173` | Frontend origin allowed in SIWE `URI:` field |
| `CHAIN_ID` | No | `11155111` | `31337` (Hardhat) or `11155111` | Expected EVM chain ID in SIWE message |
| `COOKIE_SECURE` | No | `true` | `false` (local HTTP) | Must be `true` when `COOKIE_SAMESITE=None` |
| `COOKIE_SAMESITE` | No | `None` | `Strict` or `Lax` | `None` required for Vercel ↔ Render cross-site cookie |
| `CORS_ORIGINS` | No | `https://ecoapp-chi.vercel.app` | `http://localhost:5173` | Comma-separated allowlist; no `*` |
| `TRUSTED_PROXIES` | No | `<render-proxy-cidr>` or unset | unset | Empty ignores spoofed `X-Forwarded-For` |
| `PINATA_JWT` | **Yes** | `<pinata-jwt-token>` | `<pinata-jwt-token>` | Server-side IPFS upload credential |
| `PINATA_API_KEY` | **Yes** | `<pinata-api-key>` (if not using JWT) | `<pinata-api-key>` | Optional alternative to `PINATA_JWT` |
| `PINATA_SECRET_KEY` | **Yes** | `<pinata-secret-key>` (if not using JWT) | `<pinata-secret-key>` | Optional alternative to `PINATA_JWT` |
| `RPC_URL` | No | `https://ethereum-sepolia.publicnode.com` | `http://127.0.0.1:8545` | Sepolia RPC endpoint for receipt verification |
| `ECO_CHAIN_TREE` | No | `0x693B6876782322f4eEA9e18674FC13b2A50a4A32` | `<deployed-tree-address>` | Filters verified `CreditsMinted` events |
| `ECO_TOKEN` | No | `0xA28D03cB6e7360815C4bF44bD31f2e69D4645E8d` | `<deployed-token-address>` | Required for burn verification |
| `PLATFORM_WALLET` | No | `<treasury-0x-address>` | `<local-treasury-address>` | Receives marketplace ETH payments |
| `ETH_INR_RATE` | No | `320000` | `320000` | Valid range `[1000, 100000000]` |
| `CARBON_KG_PER_CREDIT` | No | `1000` | `1000` | kg CO2e per carbon credit |
| `IPFS_QUOTA_PER_HOUR` | No | `100` | `100` | Per-user hourly upload limit |

### Vercel (Frontend `VITE_*`)

| Variable | Secret? | Vercel Example Format | Local Dev Format | Notes |
| --- | --- | --- | --- | --- |
| `VITE_API_URL` | No | `https://eco-app-1.onrender.com` | `http://localhost:8080` | Required at build time; no trailing slash |
| `VITE_SIWE_DOMAIN` | No | `ecoapp-chi.vercel.app` | `localhost` | **Must match** backend `SIWE_DOMAIN` |
| `VITE_CHAIN_ID` | No | `11155111` | `31337` (Hardhat) or `11155111` | Must match backend `CHAIN_ID` |
| `VITE_RPC_URL` | No | `https://ethereum-sepolia.publicnode.com` | `http://127.0.0.1:8545` | Sepolia RPC for MetaMask network setup |
| `VITE_EXPLORER_URL` | No | `https://sepolia.etherscan.io` | `https://sepolia.etherscan.io` | Block explorer link base |
| `VITE_ECO_TOKEN` | No | `0xA28D03cB6e7360815C4bF44bD31f2e69D4645E8d` | `<deployed-token-address>` | Sepolia `EcoToken` address |
| `VITE_ECO_CHAIN_TREE` | No | `0x693B6876782322f4eEA9e18674FC13b2A50a4A32` | `<deployed-tree-address>` | Sepolia `EcoChainTree` address |
| `VITE_REPLANTATION_REGISTRY` | No | `0xE83Ee110B13feAFE3220e9C58E3EFa45c2567909` | `<deployed-registry-address>` | Sepolia `ReplantationRegistry` address |

---

## 6. Promote a Verifier in Production

A verifier needs **both** the database role and the on-chain `VERIFIER_ROLE`:

1. Have the verifier sign in once at `https://ecoapp-chi.vercel.app` so their row exists in `users`.
2. In **Supabase -> SQL Editor**, promote the wallet:

   ```sql
   UPDATE users
   SET role = 'verifier'
   WHERE LOWER(wallet_address) = LOWER('<address>');
   ```

3. Grant the on-chain `VERIFIER_ROLE` on `EcoChainTree` (`0x693B6876782322f4eEA9e18674FC13b2A50a4A32`) from an account holding `DEFAULT_ADMIN_ROLE`:

   ```bash
   cd blockchain
   CONTRACT=EcoChainTree \
   CONTRACT_ADDRESS=0x693B6876782322f4eEA9e18674FC13b2A50a4A32 \
   GRANTEE=<address> \
   ROLE=VERIFIER_ROLE \
   npx hardhat run scripts/grant-role.js --network sepolia
   ```

4. Have the user refresh or re-login (the backend reads roles from the database with up to a 60-second per-process cache).

---

## 7. Post-Deploy Smoke Check

1. Check backend health (expect `200 {"status":"ok"}`, allowing up to 60s on first free-tier wake-up):

   ```bash
   curl -i https://eco-app-1.onrender.com/healthz
   ```

2. Open `https://ecoapp-chi.vercel.app/login`, connect MetaMask on **Sepolia**, and sign the SIWE message.
3. Navigate to `/dashboard`, `/profile`, and `/verification` (if verifier) and reload the browser tab on each route to verify Vercel SPA rewrites return `200` instead of `404`.
