# Dashboard

React and TypeScript, built with Vite. The public pages read one file, `public/data/site.json`, which is written by
`python -m ml.amex.site_data` from the repo root. Never edit that file by hand. The design is in
[docs/UI_DESIGN.md](../docs/UI_DESIGN.md).

```bash
npm ci
npm run dev         # http://localhost:5173
npm run lint
npm run typecheck
npm test
npm run build       # writes dist/
```

The build ends with `build/previews.tsx`. It writes one HTML file per page with that page's link preview tags, and draws the
preview image from the data file. Set `SITE_URL` if the site isn't served from Vercel's production address.
