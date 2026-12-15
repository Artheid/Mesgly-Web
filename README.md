# Mesgly-Web

The official production Telegram Web-style headless client for **Mesgly** (`https://mesgly.artheid.workers.dev`), built by **Artheid Studio** with [@MesglyBot](https://t.me/MesglyBot) integration.

## Modular Repository Structure

```text
Mesgly-Web/
├── index.html          # Semantic HTML5 layout, Telegram-style fixed top header, sliding drawer & views
├── css/
│   ├── main.css        # Telegram dark palette (#0f0f12, #1e1e24), buttery vertical scrolling, button hierarchy
│   ├── nav.css         # Telegram-style fixed header bar, sliding drawer menu, profile header & active pills
│   ├── cards.css       # Dark metric cards (#1e1e1e), NGL-style send card, radar, lucky spin, modals
│   └── chat.css        # Telegram-style live chat bubbles, timestamps, and inline keyboard buttons
├── js/
│   ├── config.js       # Internal API endpoint constant, session store, catalogs, shared helpers
│   ├── nav.js          # Drawer toggle, top-bar handlers, 10-view router, OTP & profile binding
│   ├── home.js         # Dashboard metrics, secret link copy, crush match radar, 0-500 weighted lucky spin
│   ├── messages.js     # People messages, gender/device/city clue unlocks, 20-coin anonymous reply
│   ├── chat.js         # Interactive @MesglyBot Telegram Web live chat engine
│   ├── shop.js         # 10-tier Coin & VIP store, bKash/Nagad copy handlers, TrxID submission modal
│   ├── transfer.js     # Telegram-exclusive coin transfer with 6-digit OTP and 10% coin burn tax
│   └── admin.js        # Master Admin user grid, custom keyboard coin modal, long-press SVG tooltips, switches
├── LICENSE             # Standard MIT License (Copyright (c) 2026 Artheid Studio)
└── README.md           # Architecture & Cloudflare Pages deployment guide
```

## Key Architecture & Features

- **Telegram Web Navigation & Natural Scrolling**: Fixed top header bar with vector hamburger trigger, Mesgly brand + `online` indicator, sliding profile drawer with pure 20x20 vector SVGs, zero floating buttons, and natural vertical scrolling (`overflow-y: auto; -webkit-overflow-scrolling: touch`) with zero horizontal overflow.
- **Anonymous Confession Sender (`/?u=TARGET_ID`)**: Fetches recipient profile, shuffles prompts with interactive Dice button, 0/500 character counter, 1-tap Relation & Gender tags, and sends payloads automatically tagged as `websent`.
- **1-to-1 Telegram Sync & OTP Lock**: Links web and `@MesglyBot` sessions via 6-digit OTP and protects ownership transfers with a security confirmation OTP.
- **10-Tier Store & Coin Transfer**: 5 Coin Packs (`25–500 BDT`) + 5 VIP Passes (`3-Day` to `90-Day`), bKash/Nagad TrxID checkout modal, and Telegram-gated coin transfers with a 10% coin burn tax.
- **Master Admin Center**: Gated strictly when authenticated UID matches admin authorization, featuring live-searchable unlimited user grid, icon-only SVG toolbars, custom keyboard coin modal (no preset chips), iOS-style switches, and 1-click order approvals.

## Cloudflare Pages / Workers Deployment

1. Connect the `Mesgly-Web` repository to **Cloudflare Pages** (or deploy static assets via Wrangler).
2. Leave **Build command** empty (native ES modules + CSS) or run `npm run build` with output directory `dist`.
3. Map the production domain to `https://mesgly.artheid.workers.dev`.

## Official Links & Support

- **App Home**: [support.artheid.workers.dev/pages/app-home?app=mesgly](https://support.artheid.workers.dev/pages/app-home?app=mesgly)
- **Support Portal**: [support.artheid.workers.dev](https://support.artheid.workers.dev/)
- **Telegram Bot**: [@MesglyBot](https://t.me/MesglyBot)
- **Studio Email**: `artheidstudio@gmail.com`

## License

MIT License © 2026 Artheid Studio. All rights reserved.
