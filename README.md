# teenjb.me

| Source | Published URL |
| --- | --- |
| `portfolio/` | `/` including the existing résumé, articles and assets |
| `identity-share/` | `/identity-share/` |
| `folio/dist/` built from `folio/` | `/folio/` |

## Local preview

Use Node.js 24 or later. From the repository root, run

```sh
node --test portfolio/tests/*.test.mjs identity-share/tests/*.test.mjs
(cd folio && npm ci && npm run build)
node build-site.mjs
python3 -m http.server 8080 --bind 127.0.0.1 --directory _site
```

Open [the portfolio](http://127.0.0.1:8080/), [Identity Share](http://127.0.0.1:8080/identity-share/) or [Folio](http://127.0.0.1:8080/folio/). Each PWA has its own directory and service worker scope. The apps share the site's browser origin. Use trusted scripts throughout the site and export important books before clearing site data.

Rebuild Folio after editing its source, then run `node build-site.mjs` again. This recreates the ignored `_site/` directory. Keep private documents outside the static folders. GitHub Actions publishes the committed site assets and the generated Folio build.

## First deployment

1. **Before merging the new layout into main**, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. Keep the custom domain `teenjb.me` and HTTPS enabled. Publishing directly from the branch root would omit the compiled app and homepage.
2. Merge into `main`. Check **Actions → Publish site**. To redeploy manually, run this workflow on `main`.
3. Verify the three URLs above on the custom domain, then reload both apps offline after their service workers finish installing.

The [Pages workflow](.github/workflows/pages.yml) also publishes after the scheduled [Medium refresh](.github/workflows/refresh-medium.yml) succeeds. Run `node portfolio/scripts/fetch-medium-feed.mjs` to refresh the feed locally.
