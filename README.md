# Mesgly-Web

Clean, minimalist frontend client for the **Mesgly** anonymous messaging platform by **Artheid Studio**.

- **Production Web Client**: `https://mesgly.artheid.workers.dev`
- **Official Bot Companion**: [@MesglyBot](https://t.me/MesglyBot)
- **Privacy Policy**: [Privacy Docs](https://support.artheid.workers.dev/pages/docs?id=doc_mesgly_privacy)
- **Terms of Service**: [Terms Docs](https://support.artheid.workers.dev/pages/docs?id=doc_mesgly_terms)
- **Studio Contact**: `artheidstudio@gmail.com`

## Modular Repository Architecture

```text
Mesgly-Web/
├── index.html          # Semantic HTML5 shell, fixed topbar, sliding drawer & send card (?u=)
├── css/
│   ├── main.css        # Google Flow deep OLED dark palette (#0b0b0e), grid utilities & zero overflow
│   ├── nav.css         # Top bar, sliding drawer menu, verified badge & drawer footer
│   ├── cards.css       # Hero horizontal card reel, 1-tap prompt chips, store, admin & modals
│   └── chat.css        # Edge-to-edge Telegram Web chat canvas, bubbles & [/] command sheet
├── js/
│   ├── config.js               # Silent internal API constant, constants & shared state
│   ├── firebase.js             # Firestore SDK initialization & catalog fallback
│   ├── api.js                  # Live CORS-safe fetch engine
│   ├── state.js                # Onboarding-gated 8-digit Web ID, TMA auto-login & localStorage persistence
│   ├── nav.js                  # View router, drawer toggle & 1-tap autofill confession sender (?u=)
│   ├── home.js                 # Hero Horizontal Card Reel spinner, live countdown & onboarding flow
│   ├── messages.js             # Anonymous inbox, sender clue unlocker & 1-tap starter replies
│   ├── chat.js                 # Pure Telegram Web bot chat, [/] sheet & /profile Name/Age editor
│   ├── shop.js                 # Live Coin/VIP packages, live payment numbers & TrxID orders
│   ├── adsgram.js              # Opt-in Telegram Mini App rewarded video ads & cooldown timer
│   ├── auth.js                 # 2-step Telegram OTP handshake & admin unlock
│   └── admin.js                # Master Admin Panel with 1-click Delete/Ban/Unban/Coins controls
├── firebase-applet-config.json # Provisioned Firebase project & Firestore database config
├── firebase-blueprint.json     # Firestore entities and collection schema blueprint
├── firestore.rules             # Hardened Firestore security rules
├── LICENSE                     # MIT License (Copyright (c) 2026 Artheid Studio)
└── README.md
```

Powered by MesglyBot | Copyright © 2026 Artheid Studio. All rights reserved.
