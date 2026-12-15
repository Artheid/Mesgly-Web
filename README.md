# Mesgly-Web

The official production headless web client for **Mesgly** (`https://mesgly.artheid.workers.dev`), built by **Artheid Studio** and powered by **The Brain** backend engine (`https://mesgly-api.artheid.workers.dev`) and [@MesglyBot](https://t.me/MesglyBot).

## Architecture Overview

Mesgly-Web is a zero-dependency static client (`index.html`, `style.css`, `app.js`) engineered with strict mobile-native hardware locks (zero horizontal overflow, viewport zoom lock, global `user-select: none` with `.allow-copy` exceptions) and responsive desktop/tablet sidebar navigation.

### Core Modules & Workflows

1. **Anonymous Confession Receiver (`?u={UID}` / `?user={UID}`)**:
   - Fetches recipient profile and rotating prompts via `GET /api/form?u={u}`.
   - Supports dice prompt shuffling (`🎲`), 500-char composer, optional nickname, 1-tap connection/gender tags, and `POST /api/send`.
2. **Onboarding & Session Caching (`mesgly_web_session`)**:
   - First-time visitors receive an animated Welcome Modal with platform rules, privacy terms, and a **10 free coins** starter gift.
   - Returning users bypass onboarding directly into their cached dashboard.
3. **1-to-1 Telegram Binding & Ownership Transfer**:
   - 6-digit OTP verification via `@MesglyBot` locks a Telegram account 1-to-1 to a web session (`https://mesgly.artheid.workers.dev/?u={TELEGRAM_UID}`).
   - Unlinking or transferring ownership requires a dedicated security confirmation OTP delivered via `@MesglyBot`.
4. **Coin Transfer System (Telegram Exclusive + 10% Burn Tax)**:
   - Restricted to Telegram-connected accounts with 6-digit OTP confirmation and an automatic 10% coin burn tax.
5. **10-Tier Coin & VIP Store**:
   - 5 Coin Packs (25 BDT to 500 BDT) and 5 VIP Passes (3-Day to 90-Day Semester Pass) with copyable bKash/Nagad numbers and TrxID order submission.
6. **Master Admin Center (`ADMIN_ID` Gated)**:
   - Icon-only SVG action toolbar (`🪙`, `🚫`, `👑`, `🔍`) with long-press micro-tooltips, custom keyboard coin modal, unlimited live-searchable user grid, iOS maintenance/ads switches, and 1-click order approvals.
7. **Interactive Modules**:
   - Home Dashboard (Crush Radar + Daily Spin `0–500`), People Messages (Clue Unlocker + 20-coin Paid Reply), `@MesglyBot` Web Chatbot, Dual Leaderboards, Profile & Telegram Connect, and Artheid Studio Contact Portal.

## Repository Files

```text
.
├── index.html   # Semantic HTML5 shell, locked viewport, OG tags, 8 module views & modals
├── style.css    # Dark glassmorphism UI, purple-cyan accents, hardware & scroll locks
├── app.js       # Session state, Brain API client, OTP/coin modals, long-press handlers
├── LICENSE      # MIT License (Copyright 2026 Artheid Studio)
└── README.md    # Architecture & Cloudflare Pages deployment guide
```

## Cloudflare Pages / Workers Deployment

1. Connect the `Mesgly-Web` repository to **Cloudflare Pages** (or deploy static assets via Wrangler).
2. Leave **Build command** empty (pure static HTML/CSS/JS) or use `npm run build` with output directory `dist` if bundling via Vite.
3. Set **Build output directory** to `/` (static) and bind the production domain `https://mesgly.artheid.workers.dev`.

## Official Links & Support

- **App Home**: [support.artheid.workers.dev/pages/app-home?app=mesgly](https://support.artheid.workers.dev/pages/app-home?app=mesgly)
- **Support Portal**: [support.artheid.workers.dev](https://support.artheid.workers.dev/)
- **Telegram Bot**: [@MesglyBot](https://t.me/MesglyBot)
- **Studio Contact**: `artheidstudio@gmail.com`

## License

MIT License © 2026 Artheid Studio. All rights reserved.
