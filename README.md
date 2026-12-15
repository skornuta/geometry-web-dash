# Geometry Dash 2.2 Web Port

A high-performance, 1:1 web port of **Geometry Dash 2.2** built with vanilla **TypeScript + WebGL2**. 

Unlike emulators or binary recompilations, this engine is ultra-lightweight (~450 KB asset footprint), runs natively at **240 Hz**, and achieves locked 60/120/240 fps across all browsers and weak hardware.

# Find the game either at my other repo: [https://github.com/skornuta/geometry-web-dash-demo](https://github.com/skornuta/geometry-web-dash-demo)
# or at [https://geometryweb.me](https://geometryweb.me)

## Features & Progress

This is a project that has taken me almost A HUNDRED HOURS, which is insane. Updates are coming almost daily, and it is almost perfect. I recently setup servers using cloudflare, and even got online levels to work! Not all render or even load, but I am trying to fix as much as I can. Hopefully I can get it to work one day.

- All main levels work, with almost 0 lag or differences from the main game.
- It works on strong, and even weak hardware (like school chromebooks).
- All of the physics were read from the actual game from my gd-physics-reader mod, which used Geode SDK to read game data.
- Almost perfect physics, with some issues like robot and ufo that still need working on

## Getting Started

### Prerequisites
- Node.js 18+ and `npm`

### Setup & Run
```bash
# Clone the repository
git clone https://github.com/skornuta/geometry-web-dash.git
cd geometry-dash/web-port

# Install dependencies
npm install

# Copy game assets from your own Geometry Dash install
# (put GD's Resources folder at ../steam-gd/Resources first;
#  game files are never committed to this repo)
npm run assets

# Start the Vite development server
npm run dev
```

### Running Tests & Verification
```bash
# Run unit tests (370+ passing)
npm test

# Run TypeScript type check
npx tsc --noEmit

# Run headless 22-level physics sweep
npm run sweep
```
