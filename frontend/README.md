# The site

React and TypeScript, built with Vite. The design is in [docs/UI_DESIGN.md](../docs/UI_DESIGN.md).

```bash
npm ci
npm run dev         # http://localhost:5173
npm run lint
npm run typecheck
npm test
npm run build       # writes dist/, and checks that it holds nothing private
```

## Where the numbers come from

- **Results pages** read one file, `public/data/site.json`, written by `python -m ml.amex.site_data` from the repository root.
- **Generated customers** are in `public/data/illustrative/`, written by `npm run illustrative`. See
  [docs/SYNTHETIC_DEMO.md](../docs/SYNTHETIC_DEMO.md).

Never edit these files by hand.

## The scoring function

`scoring/` holds the function behind the what-if panel. It accepts the ID of a generated customer, a scope and slider values, and
nothing else. It reads the trained models from `../models/serving/`, or from the folder in `SCORING_PACKAGE`. They are not in this
repository: `python -m ml.amex.serving_export` writes them. `npm run dev` runs the same function. Without the models, the panel
says that scoring is unavailable, and the comparison with Python is skipped.

`npm run build:vercel` builds the site and the function for Vercel. It downloads the models from a private repository with
`MODEL_REPO_TOKEN`, at the version in `scoring/model-version.json`.

## The local pages

`src/local/` shows real customers from your own copy of the data. These pages work only under `npm run dev`, while the API in
`../app` is running, and are not part of any build.

## Link previews

The build ends with `build/run.mjs`. It writes one HTML file per page with that page's link preview tags, and draws the preview
image from the data file. Set `SITE_URL` if the site isn't served from Vercel's production address.
