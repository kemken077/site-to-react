# site-to-react

A CLI tool that renders a live website with a real browser and rebuilds it as a
plain **React + Vite** project: markup converted to JSX, stylesheets inlined,
and images/fonts downloaded locally.

It produces a *structural and visual* replica — the original page's own
JavaScript (event handlers, client-side routing, app logic) is **not** carried
over. Think of the output as a high-fidelity static starting point you then make
interactive yourself.

## Install

```bash
npm install
npx playwright install chromium   # one-time browser download
```

## Usage

```bash
node src/index.js <url> [outputDir]

# example
node src/index.js https://example.com my-replica
```

Then run the generated project:

```bash
cd my-replica
npm install
npm run dev
```

## How it works

1. **`scraper.js`** — launches headless Chromium (Playwright), loads the URL,
   waits for the network to settle, scrolls to trigger lazy assets, then grabs
   the fully-rendered DOM via `page.content()` plus every asset response.
2. **`assets.js`** — writes images, fonts, and media to `public/assets/` and
   builds a map from original URL → local path.
3. **`htmlToJsx.js`** — parses the DOM and emits JSX, handling:
   - attribute renames (`class`→`className`, `for`→`htmlFor`, etc.)
   - inline `style="..."` → React style objects (with camelCasing + custom props)
   - self-closing void elements (`<img />`, `<br />`)
   - boolean attributes, HTML comments → `{/* */}`
   - asset URL rewriting in `src`/`srcset`/`poster` and CSS `url(...)`
   - stripping `<script>` and inline event handlers
4. **`scaffold.js`** — writes a runnable Vite project: `index.html`,
   `src/main.jsx`, `src/App.jsx`, ordered stylesheets, and `package.json`.

## Known limitations

- No original JS behaviour (carousels, menus, SPA routing) — markup + styles only.
- Inputs are rendered uncontrolled (`defaultValue`/`defaultChecked`) to avoid React warnings.
- SVG covers common presentation attributes; exotic namespaced attrs may need touch-ups.
- Sites behind auth, aggressive bot protection, or heavy lazy-loading may need
  tweaks to the wait/scroll logic in `scraper.js`.
- Use this on sites you own or have permission to copy. Don't replicate sites to
  impersonate them.
