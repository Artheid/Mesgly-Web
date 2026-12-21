# Mesgly Web

Production web companion and Telegram Mini App frontend for **Mesgly** (`https://mesgly.artheid.workers.dev`) by **Artheid Studio**.

## Architecture
- `index.html` — Single-page application shell with anonymous confession form (`/?u=TARGET_ID`), slide-out navigation drawer, and modular dashboards.
- `css/main.css`, `css/nav.css`, `css/cards.css`, `css/chat.css` — Deep OLED dark theme, responsive navigation drawer, hero horizontal card reel spinner, and Telegram-inspired chat canvas.
- `js/config.js` — Application constants, state store, modal helpers, and silent Brain endpoint configuration.
- `js/api.js` — REST client with CORS handling and dev proxy fallback.
- `js/state.js` — Persistent session store (`localStorage` + IndexedDB), TMA auto-login, and onboarding registration.
- `js/nav.js` — View router, top bar, drawer synchronization, leaderboard, and confession send flow.
- `js/home.js` — Dashboard home, onboarding modal, hero horizontal card reel spinner, and live cooldown countdown.
- `js/messages.js` — Secret inbox filters, clue unlocker, and reply modal with 1-tap starter chips.
- `js/chat.js` — Interactive MesglyBot chat interface, slash-command sheet, and `/profile` editor.
- `js/shop.js` — Coins & VIP store with bKash/Nagad checkout and order history.
- `js/adsgram.js` — Opt-in fullscreen AdsGram TMA rewarded ad flow and cooldown timer.
- `js/auth.js` — Settings profile view and 2-step 6-box Telegram OTP account linking.
- `js/admin.js` — Gated Master Admin panel for order approvals, user management, store config, and AdsGram controls.
- `js/firebase.js` — Public Firestore catalog fallback reader.

## Commands
- `npm run dev` — Local development server on port 3000
- `npm run build` — Production bundle via Vite
- `npm run lint` — TypeScript check
