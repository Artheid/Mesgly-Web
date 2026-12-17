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
│   ├── main.css        # Telegram/Material dark palette, smooth vertical scroll, zero overflow
│   ├── nav.css         # Top bar, sliding drawer menu, verified badge & drawer footer
│   ├── cards.css       # Dashboard cards, 6-box OTP grid, store, admin & modals
│   └── chat.css        # Edge-to-edge Telegram Web chat canvas, bubbles & [/] command sheet
├── js/
│   ├── config.js               # Silent internal API constant, constants & shared state
│   ├── firebase.js             # Firestore SDK initialization, testConnection & catalog fallback
│   ├── api.js                  # Live CORS-safe fetch engine with Firestore store fallback
│   ├── state.js                # 8-digit numeric Web ID session & localStorage cache
│   ├── nav.js                  # View router, drawer toggle & confession sender (?u=)
│   ├── home.js                 # Live dashboard stats, 1-click secret link copy & Lucky Spin
│   ├── messages.js             # Anonymous inbox, sender clue unlocker & paid replies
│   ├── chat.js                 # Pure Telegram Web bot chat & [/] command bottom sheet
│   ├── shop.js                 # Live Coin/VIP packages, live payment numbers & TrxID orders
│   ├── auth.js                 # 2-step Telegram OTP handshake & admin unlock
│   └── admin.js                # Gated Master Admin Panel (users, custom coin modal, toggles, orders)
├── firebase-applet-config.json # Provisioned Firebase project & Firestore database config
├── firebase-blueprint.json     # Firestore entities and collection schema blueprint
├── firestore.rules             # Hardened Firestore security rules
├── LICENSE                     # MIT License (Copyright (c) 2026 Artheid Studio)
└── README.md
```

Powered by MesglyBot | Copyright © 2026 Artheid Studio. All rights reserved.
