# js_isometric_harvest_threejs

# Currently W.I.P.

## Play it now: https://pemmyz.github.io/js_isometric_harvest_threejs/

# 🌲 Dickman Harvest

# DICKMAN HARVEST -- Isometric 3D Forest Survival & Farming

[![Three.js](https://img.shields.io/badge/Three.js-0.187.0-black?style=flat&logo=three.js)](https://threejs.org/)
[![PeerJS](https://img.shields.io/badge/PeerJS-1.5.5-00b894?style=flat)](https://peerjs.com/)
[![WebGL](https://img.shields.io/badge/Renderer-WebGL%20Orthographic-e17055?style=flat)](https://get.webgl.org/)
[![Zero
Build](https://img.shields.io/badge/Setup-Vanilla%20ES6%20Modules-f5b935?style=flat)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules)

A browser-based 3D isometric forest survival and homestead farming game
inspired by classic 16-bit cozy farming sims. Built from scratch with
Three.js, procedural pixel-art textures, Web Audio synthesis, A\*
pathfinding, an autonomous farming bot, local split-screen, and PeerJS
peer-to-peer online co-op.

Carve a thriving homestead out of an untouched **72×72 procedural
wilderness**: fell ancient trees, mine mineral boulders, toss stones
into the bottomless pond, till the earth across four seasons, upgrade
your tools, and explore cozy cabin life solo or with a partner!

------------------------------------------------------------------------

## 🌟 Features

### 🎮 Game Modes

-   **1 Player (Solo Homestead):** Explore the wilderness, gather
    resources, craft tool upgrades, and farm across five local save
    slots.
-   **Online Co-op (PeerJS WebRTC):** Host a peer-to-peer room with a
    six-character code, shareable invite URL (`?join=CODE`), and
    built-in QR code. Includes world snapshot syncing, incremental
    tile/drop updates, synchronized sleep, ping telemetry, and in-game
    chat.
-   **2P Local Split-Screen Co-op:** Enable **Co-op Splitscreen** in
    Options (`O`). The game shares one camera when players are nearby
    (within 8.5 world units) and automatically switches to side-by-side
    views using WebGL scissor testing when they move apart.
-   **Autonomous Bot Mode:** Toggle the bot at any time with `G` or the
    top-left **🤖 Bot** drawer. It can chop, mine, clear brush, till,
    plant, water, collect items, refill at the pond, and sleep in the
    cabin.

### 🗺️ Procedural 72×72 Wilderness & Cabin Interior

-   **5,184-tile procedural map:** Generated with multi-octave noise,
    navigable forest trails, pond banks, wildflowers, bushes, and grass
    tufts.
-   **Six tree varieties and stumps:** Young Sapling, Birch, Nordic
    Pine, Oak, Large Old Tree (Ancient Hardwood), and Rare Elderwood
    (Golden Resin), with hit reactions and falling animations.
-   **Four rock types and a bottomless pond:** Small Stones can be mined
    or picked up and thrown into the pond with parabolic physics and
    splash ripples. Field Rocks, Forest Boulders, and Mineral Deposits
    provide additional obstacles and resources.
-   **Enterable cozy cabin:** Explore an interior with a crackling
    fireplace, woven rug, bed, merchant ledger desk, and exit doormat.
    Sleep to save and advance time to `06:00 AM`; use the desk to buy,
    sell, and upgrade tools.
-   **Occlusion silhouette:** A stencil-based effect draws a crisp
    golden outline around the farmer when hidden behind tall trees,
    rocks, or the cabin.

### 🌱 Four Seasons, Weather & Farming

-   **Dynamic calendar and day/night cycle:** Four seasons---Spring 🌸,
    Summer ☀️, Autumn 🍂, and Winter ❄️---with 12 days per season. Each
    day runs from `06:00 AM` to midnight, with sunrise, daylight,
    sunset, night lighting, glowing cabin windows, and placed lanterns.
-   **Dynamic weather:** Rainstorms in Spring--Autumn water farm tiles
    and spawn rain particles. Autumn brings drifting leaves; Winter
    brings frost and snow.
-   **Eight crops and regrowth:** Turnip, Carrot, Potato (bonus yield
    chance), Strawberry (regrows), Tomato (regrows), Corn (regrows),
    Cabbage, and Pumpkin. Watered seeds sprout in real time and grow
    overnight. Watered crops can also grow out of season, with an
    additional day required.
-   **Patch planting and watering:** Manual planting and watering use
    smart 3×3 patch alignment. The bot has independently configurable
    1×1, 3×3, and 6×6 planting and watering grids.

### 🛠️ Tools, Smithy Upgrades & 120-Slot Backpack

-   **Four upgradeable tools:** Forest Axe, Miner Pickaxe, Iron-Shod
    Hoe, and Watering Can. Upgrade tiers are Wooden (T1), Copper (T2),
    Iron (T3), Steel (T4), and Crystal (T5) for the Watering Can, which
    reaches 256 water capacity.
-   **Five-page backpack:** 120 slots total, with 24 slots per page and
    stackable resources, seeds, crops, rations, saplings, and placeable
    decorations such as Farm Lanterns and Wooden Fences.
-   **Ten-slot quickbar:** Quickly access equipped tools, seeds, and
    items.
-   **Five local save slots:** Saves display playtime (`HH:MM:SS`), days
    passed, season/day, gold, and farmer level. Slots include delete
    confirmation.

### 🤖 Configurable Automation Bot (`PlayerBot`)

-   **Granular task toggles:** Independently enable or disable chopping
    trees and stumps, mining rocks, clearing grass and bushes, tilling
    soil, harvesting, planting, watering, collecting drops, sleeping at
    night, and continuous expansion.
-   **Crop selection:** Choose `Auto (In-Season)` or a specific crop for
    automated planting.
-   **Pond and cabin routing:** The bot tracks watering-can capacity,
    finds routes to the pond and cabin, clears blocking trees or rocks
    when necessary, refills at the shoreline, returns to its work area,
    and walks to bed at `7:30 PM`.
-   **Custom work areas:** Choose `4×4`, `6×6`, `8×8`, `12×12`, or
    `Full Map` work areas, with separate planting and watering grid
    sizes.

### 🌐 PeerJS P2P Online Co-op & QR Invites

-   **No game-specific backend:** Direct browser-to-browser WebRTC data
    channels using PeerJS room IDs in the `forest-furrows-p2p-CODE`
    format.
-   **QR invitations:** Built-in pure-JavaScript QR canvas renderer and
    clipboard helper for sharing room links.
-   **Reliable messaging and telemetry:** Heartbeat ping/pong, P2P and
    server ping displays, ACK-verified and deduplicated message queues,
    automatic reconnect with exponential backoff, and co-op chat with
    delivery status.

> PeerJS still relies on its signaling infrastructure to establish peer
> connections. Game state is exchanged directly between connected
> browsers.

### 🔊 Procedural Pixel Art & Web Audio

-   **No external image or audio assets required:** Ground tiles, bark,
    foliage, rocks, crop growth stages, item icons, and the 18-column ×
    4-direction animated farmer spritesheet are generated procedurally
    on HTML5 canvases by `TextureAtlas.js`.
-   **Synthesized sound effects:** `AudioManager.js` generates sounds
    for chopping, falling trees, mining, hoeing, planting, watering,
    pond splashes, harvesting, pickups, coins, footsteps, eating, and
    sleeping.
-   **Ambient audio:** Dynamic wind, daytime birds, nighttime crickets,
    and a nostalgic music-box motif.

### ⚙️ Graphics, Performance & Developer Options

-   **Chunk distance culling:** Hides off-screen 4×4 tile chunks outside
    the isometric camera frustum.
-   **Rendering optimizations:** Shared low-poly geometry and materials,
    frozen static object matrices (`matrixAutoUpdate = false`), crisp 1×
    pixel scaling, a 1024px shadow map, local-only tree wind sway, and a
    capped 55-particle pool.
-   **FPS counter:** Displays live rendering performance.
-   **Run in background:** An optional Web Worker/interval ticker lets
    the game and bot continue while the tab is unfocused or minimized.
    Otherwise, the game pauses cleanly.
-   **Developer cheats:** Toggleable **Free Everything**, **Never
    Tired** (infinite energy), and **Unlimited Seeds** options.

------------------------------------------------------------------------

## 🕹️ Controls

### Desktop --- Keyboard & Mouse

  -------------------------------------------------------------------------
  Action              Player 1 (Solo /  Player 1 (Local   Player 2 (Local
                      Online)           Split-Screen)     Split-Screen)
  ------------------- ----------------- ----------------- -----------------
  **Move**            `W A S D` or      `W A S D`         `← ↑ ↓ →`
                      `← ↑ ↓ →`                           

  \*\*Click-to-move & Left-click        Left-click        ---
  act (A\*)\*\*       ground/object     ground/object     

  **Run**             Hold `Shift`      Hold `Shift`      ---

  **Use equipped      `Space` or        `Space` or        ---
  tool/seed**         left-click        left-click        

  **Context action**  `E` or            `E` or            ---
  (cabin, shop,       right-click       right-click       
  harvest,                                                
  carry/throw stone,                                      
  eat)                                                    

  **Quickbar slot**   `1`--`9`, `0`, or `1`--`9`, `0`, or ---
                      mouse wheel       mouse wheel       

  **Backpack / Shop / `I` or `Tab` /    `I` or `Tab` /    ---
  Bot / Options**     `B` / `G` / `O`   `B` / `G` / `O`   

  **Mute / Fullscreen `M` / `F` / `Esc` `M` / `F` / `Esc` ---
  / Pause**                                               
  -------------------------------------------------------------------------

### Gamepads

-   **Player 1 (Gamepad 1):** The left analog stick moves the on-screen
    virtual cursor (`#gamepad-cursor`). `A` or `B` triggers the primary
    click/action at the cursor. Button 2 (`X`) sprints.
-   **Player 2 (Gamepad 2, local split-screen):** The left analog stick
    moves Player 2 independently.

### Mobile & Tablet --- Touch

-   **Tap-to-move and act:** Tap a tile to pathfind with A\* and
    interact automatically on arrival.
-   **On-screen action buttons:** Bottom-right **🏃 Run** (toggle), **✋
    Act** (interact/harvest/carry), and **⚡ Use** (use equipped
    tool/seed). A translucent bottom-left **⚡ MB1** button is available
    on touch devices and in fullscreen.
-   **Fullscreen and Wake Lock:** A persistent **⛶ Fullscreen** button
    (`F`) and Screen Wake Lock API (with a silent-video fallback) help
    keep mobile screens awake.

------------------------------------------------------------------------

## 🌱 Farming & Survival Mechanics

-   **Crop growth:** Watered seeds sprout visually after approximately
    10 seconds and advance daily overnight. Growth speed is 1.0× in
    Spring and Autumn and 1.25× in Summer.
-   **Out-of-season growth:** Watered crops can continue growing out of
    season, including during Winter, at the cost of one additional
    required growth day.
-   **Bottomless pond:** Refills the Watering Can to capacity and
    swallows small stones---picked up with `E` or thrown from the
    inventory---for bonus XP and water ripple effects.
-   **Midnight exhaustion:** Staying awake until `12:00 AM` causes the
    farmer to pass out and wake the next morning with 65% Energy and 80%
    HP. Sleeping in the cabin beforehand restores the farmer.

------------------------------------------------------------------------

## 📂 Project Architecture

The project uses standard, zero-build ES6 modules.

``` text
js_isometric_harvest_threejs/
├── index.html               # HTML shell, HUD, modals, CDN import map
├── styles/
│   └── main.css             # Retro wood-and-parchment UI and responsive HUD
└── js/
    ├── main.js              # Renderer, cameras, split-screen, game loop and P2P wiring
    ├── Config.js            # World constants, seasons, trees, rocks, crops, tools and options
    ├── WorldState.js        # World generation, A* pathfinding, growth, snapshots and saves
    ├── GameSystems.js       # HP/energy/XP, calendar, weather, inventory and shop
    ├── SceneWorld.js        # Three.js scene, cabin, stencil outlines, particles and lighting
    ├── TextureAtlas.js      # Procedural canvas textures, item icons and farmer spritesheet
    ├── PlayerController.js  # Movement, interior navigation, gamepad, co-op and targeting
    ├── PlayerActions.js     # Tool actions, planting/watering patches, harvesting and stone throwing
    ├── PlayerBot.js         # Autonomous farming, clearing, pond refilling and cabin sleeping
    ├── UIManager.js         # HUD, inventory, shop, options, saves and co-op lobby UI
    ├── AudioManager.js      # Procedural Web Audio effects and ambient audio
    ├── NetworkClient.js     # PeerJS WebRTC client, heartbeats, ACK/dedup and reconnects
    ├── QrCode.js            # Pure-JavaScript QR matrix and canvas renderer
    └── Clipboard.js         # Cross-browser and mobile clipboard helper
```

------------------------------------------------------------------------

## 🚀 Running Locally

Because the project uses standard ES modules (`type="module"`), run it
through a local HTTP or HTTPS server instead of opening `index.html`
directly with `file://`.

### Python

``` bash
python3 -m http.server 8080
```

Then open <http://localhost:8080>.

### Node.js

``` bash
npx serve .
```

### Visual Studio Code

Install the **Live Server** extension, right-click `index.html`, and
select **Open with Live Server**.

### Online co-op and QR invitations on a local network

If you host a room from `localhost`, other devices cannot use the
generated QR invite to reach your computer. Start the server using your
computer's LAN IP address instead, for example:

``` text
http://192.168.1.50:8080
```

Make sure the other device is on the same network and can access that
address. A publicly hosted HTTPS URL can also be used for invitations
over the internet.

------------------------------------------------------------------------

## ⚙️ Performance & Compatibility

-   **Rendering:** Three.js 0.187.0 using `WebGLRenderer`,
    `PCFShadowMap`, and stencil-buffer support.
-   **World rendering:** The 72×72 ground is rendered to a 1152×1152
    nearest-filtered canvas texture, with 4×4 spatial chunk culling.
-   **Memory and draw-call optimizations:** Shared geometry/material
    caches, frozen static object matrices, and capped particle pooling.
-   **Networking:** PeerJS 1.5.5 over WebRTC, using Google and
    Cloudflare STUN servers, approximately 14 Hz position updates, and
    reliable ACK-verified world updates.
-   **Browsers:** Modern desktop and mobile browsers, including Chrome,
    Edge, Firefox, and Safari, with WebGL and ES module support.

Performance varies with device hardware, browser, graphics drivers, and
world activity.

------------------------------------------------------------------------

## 📜 Credits & Inspiration

Created as a standalone browser-based 3D isometric forest survival and
farming game.

Inspirations include:

-   Classic 16-bit and PS1/SNES-era cozy farming games, including
    Harvest Moon and Stardew Valley.
-   Crisp pixel-art textures projected onto low-poly 3D isometric
    environments.
-   Procedural asset pipelines that avoid external sprite sheets and
    audio files.

## 🔗 Dependencies & Links

-   [Three.js](https://threejs.org/)
-   [PeerJS](https://peerjs.com/)
-   [JavaScript ES Modules ---
    MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules)
-   [WebGL support test](https://get.webgl.org/)

## 📄 License

This project is described as open source and intended for use,
modification, and redistribution under the **MIT License**. Include the
MIT license text in a `LICENSE` file in the repository to make the
licensing terms explicit.
