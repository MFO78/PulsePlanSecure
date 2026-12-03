# PulsePlanSecure

Hardened, HTML5-modernised edition of PulsePlan (Company Roadmap & Utilisation Planner). The original `PulsePlan` repository remains untouched.

## Included Improvements

- **Service Worker (`sw.js`):** Precaches `./` as the single canonical app shell alongside self-hosted `./vendor/jspdf.umd.min.js` and `./vendor/jspdf.plugin.autotable.min.js`, canonicalizing `./index.html` and query-string navigation writes to `./` instead of storing duplicate copies.
- **Zero Third-Party Network Origins (GDPR & Air-Gap Ready):** Bundles `jsPDF` and `jsPDF-AutoTable` locally in `src/vendor/` with verified SHA-384 `integrity` attributes (`scripts/verify-sri.mjs`) and uses the native system UI font stack, eliminating external CDN and Google Fonts connections.
- **Web App Manifest (`manifest.webmanifest`):** Aligned `theme_color` with the light-mode `<meta name="theme-color">` value to avoid splash-screen colour mismatches.
- **Subresource Integrity (`scripts/verify-sri.mjs`):** Zero-dependency Node.js utility to verify SHA-384 `integrity` hashes against the vendored PDF libraries in `src/vendor/` (with optional `--fetch-vendor` refresh).
- **Automated CI (`.github/workflows/ci.yml`):** Runs `node build.mjs` and `node test.mjs` automatically on every push and pull request to `main`.

## Importing Source Files Locally

Copy `src/`, `build.mjs`, `test.mjs`, and icon assets from your local `PulsePlan` checkout into `PulsePlanSecure`, then run:

```bash
node scripts/verify-sri.mjs
node build.mjs
node test.mjs
```

## Licence

Copyright © 2026 PulsePlanSecure Contributors.

Licensed under the **European Union Public Licence v. 1.2 (EUPL-1.2)** — see [LICENSE](./LICENSE) for the full licence text and compatible licences list.
