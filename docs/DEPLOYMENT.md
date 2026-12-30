# Deploying Featherpix

Featherpix is a static site: `web/dist/` contains everything. CI builds it
(this needs Rust, wasm-pack and clang), tests it, and deploys **that exact
tested build** to a Cloudflare Worker that serves static assets, on every push
to `main` (the `deploy` job in `.github/workflows/ci.yml`, configured by
`wrangler.jsonc`).

Live: <https://featherpix.officialchiragp1605.workers.dev>

> ⚠️ Don't let Cloudflare build the repository itself ("Workers Builds" / Git
> integration). Its build image doesn't run our Rust → WebAssembly build, so it
> publishes the raw source: an unstyled page that can't compress anything.
> GitHub Actions does the build; Cloudflare only hosts the result.

These are the one-time manual steps.

---

## 1. Put the code on GitHub ✅

Done: <https://github.com/ChiragPatankar/featherpix>.

## 2. Disconnect Cloudflare's Git build

If the Worker was created with **Import a repository**:

1. Cloudflare dashboard → **Workers & Pages** → **featherpix** → **Settings**.
2. Under **Build** (Git repository), choose **Disconnect**.

Otherwise every push triggers a Cloudflare build that overwrites the good
deployment with the raw source.

## 3. Create an API token for CI

1. **My Profile → API Tokens → Create Token → Create Custom Token.**
2. Name: `featherpix-ci`. Permissions: **Account → Workers Scripts → Edit**.
   Account resources: your account. Nothing else.
3. Create, and copy the token (it's shown only once).
4. Copy your **Account ID**: on the Workers & Pages overview page (right
   sidebar), or in the dashboard URL `dash.cloudflare.com/<account-id>/…`.

## 4. Add the secrets to GitHub

Repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | the token from step 3 |
| `CLOUDFLARE_ACCOUNT_ID` | the account ID from step 3 |

Then deploy: **Actions → CI → Run workflow**, or push any commit. When the
`Deploy to Cloudflare` job is green, check:

- <https://featherpix.officialchiragp1605.workers.dev> loads styled and compresses images
- `/png-to-webp` (clean URLs come from `html_handling` in `wrangler.jsonc`)
- `/sitemap.xml` and `/robots.txt`
- Response headers include `Content-Security-Policy` (DevTools → Network → the document)

## 5. Custom domain (optional)

1. Buy a domain (Cloudflare Registrar sells at cost; availability varies).
2. Worker → **Settings → Domains & Routes → Add → Custom domain**. If the
   domain uses Cloudflare DNS, records and HTTPS are set up automatically.
3. Update `url` in `web/site.config.ts` to the new domain and push, so
   canonical URLs, the sitemap and social cards use it.

## 6. Analytics (optional, privacy-friendly)

No analytics run by default. To count visits and compressed images without
cookies or personal data, choose one:

- **Plausible** (hosted, paid after a trial): add your domain in Plausible, then
  ```ts
  analytics: { provider: "plausible", domain: "your-domain.app" },
  ```
- **Umami** (Umami Cloud free tier, or self-hosted): create a website, then
  ```ts
  analytics: {
    provider: "umami",
    websiteId: "…",
    scriptSrc: "https://cloud.umami.is/script.js",
    // Umami Cloud's script sends events to a different host; it must be in the CSP.
    hostUrl: "https://gateway.umami.is",
  },
  ```
  Tracking only runs on the hostname in `url` (via `data-domains`), so local
  development and CI never pollute your stats.

Push. The build injects the script and adds its origin to the CSP
automatically. Custom events: `image_compressed` (props: `format`, `resized`),
`zip_downloaded` (`count`), `compare_opened`. In Plausible, add them under
**Site settings → Goals → Custom event** to see counts.

## 7. After launch: visibility checklist

- **Google Search Console** → add the property → submit `/sitemap.xml`.
- **Bing Webmaster Tools** → import from Search Console.
- Test social cards with the LinkedIn Post Inspector or an Open Graph preview tool.
- Run Lighthouse (Chrome DevTools) and <https://securityheaders.com>.
- Record a short demo (screen capture → GIF/WebP) and replace the screenshot in `README.md`.

## Deploying by hand

From the repo root, after building (`cd web && npm ci && npm run build:wasm && npm run build`):

```bash
npx wrangler@4.177.0 login
npx wrangler@4.177.0 deploy
```

## Rolling back

Worker → **Deployments** → pick an earlier version → **Rollback**.
