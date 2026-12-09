# Academia

Academia is a 2–4 player research-lab deck-builder. Use **New game** to share one screen, or use **Multiplayer** to open an online room, copy its invite link, and start once the other labs have joined.

## Local development

Run `npm ci` once, then `npm run dev` from the project root. Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) and refresh the page after editing files in `web/`. The dev server rebuilds JavaScript as you edit and serves source maps for browser breakpoints. Use `Ctrl+C` to stop it.

To debug multiplayer locally, host a room in one tab and paste its invite link into a second tab or browser profile. The local address works on the same device.

## GitHub Pages

To publish at `https://jozhang97.github.io/academia/`, put this project at the root of the `jozhang97/academia` repository. In **Settings → Pages**, choose **GitHub Actions** as the source. Run **Deploy Academia to GitHub Pages** from the **Actions** tab when ready to publish.

The workflow runs the tests and publishes the static `dist/` build. Multiplayer in a browser requires HTTPS or localhost.

## Match setup

Each match uses ten of the twenty-one University piles, displayed from highest cost to lowest, with Debt prices sorted as negative values. The setup screen previews the piles and the fixed ten-card starting deck, which includes seven CPU Hours. Local players or the online host can shuffle the selection before starting.

Workshop Posters score 1 point, Conference Papers score 3, and Journal Papers score 6. An empty Journal Paper pile ends the match after the current turn. Winning labs earn Tenure.

The game moves to Buy automatically when you have no Action you can play, and to Cleanup when you have no Buy phase moves left. Cards you can play or buy have a green border: click one to play or buy it. Click any other card, right-click or long-press any card, or focus it and press I, to read its effect and price. Play all Treasures skips Double-Billed Grant, which you play by hand. Undo (or Ctrl+Z / Cmd+Z) takes back your moves this turn, back to the last one that drew or revealed a card or passed the decision to another lab. In a local match you can also undo a move that ended your turn, until the next lab reveals their hand. Debt-priced cards add Debt, paid at one coin per Debt in the Buy phase before making any further purchase. Technical Debt is a separate card pile. Exile cards still score, and the Loot pile contains eight copies of each basic Treasure.

## Online rooms

Like [Age of Epochs](https://github.com/sokrypton/aoe/blob/main/js/net.js), Academia uses PeerJS and WebRTC with one connection from each guest to the host. The host runs the rules and sends a personalized view to each guest. The host browser holds the complete match state. Keep that browser open during play. Reloading the original host or guest tab reconnects its seat and restores the match using browser storage.

The build uses PeerJS’s default signaling and ICE configuration. If you run a private PeerServer or want a TURN relay for restrictive networks, set the `signaling` options or a `turnEndpoint` in `web/network-config.mjs` and rebuild. The optional endpoint must return `{ "iceServers": [...] }` with short-lived credentials and allow the GitHub Pages origin. Keep relay secrets on the credential issuer.
