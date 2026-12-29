# Deploying Featherpix

Featherpix is a static site: `web/dist/` contains everything. CI builds it,
tests it, and deploys **that exact tested build** to Cloudflare Pages on every
push to `main` (the `deploy` job in `.github/workflows/ci.yml`).

These are the one-time manual steps, in order. Steps 1–5 take about 15 minutes.

---

## 1. Put the code on GitHub

1. On GitHub, create an **empty** repository named `featherpix` (no README,
   license or .gitignore: the project already has them).
2. Optional: make yourself the author of every commit:
   ```bash
   git config user.name "Your Name"
   git config user.email "you@example.com"
   git rebase -r --root --exec "git commit --amend --no-edit --reset-author"
   ```
3. Push:
   ```bash
   git remote add origin https://github.com/<you>/featherpix.git
   git push -u origin main
   ```
4. The **CI** workflow starts. Rust, Web and e2e jobs should be green; the
   deploy job reports "Cloudflare secrets not set; skipping deploy" until step 4.

## 2. Create the Cloudflare Pages project

1. Sign up at <https://dash.cloudflare.com/sign-up> (free plan is enough).
2. **Workers & Pages → Create → Pages → Upload assets** ("Direct Upload").
   Name the project exactly **`featherpix`** (CI deploys to that name; change
   `--project-name` in `ci.yml` if you pick another). You can upload any small
   placeholder folder; CI replaces it.

   Alternatively, from your computer:
   ```bash
   npx wrangler@4.177.0 login
   npx wrangler@4.177.0 pages project create featherpix --production-branch main
   ```
3. Note your **Account ID**: shown in the dashboard's right sidebar (or in the
   URL: `dash.cloudflare.com/<account-id>/...`).

## 3. Create an API token for CI

1. **My Profile → API Tokens → Create Token → Create Custom Token.**
2. Name: `featherpix-ci`. Permissions: **Account → Cloudflare Pages → Edit**.
   Account resources: your account. Nothing else.
3. Create, and copy the token (it's shown only once).

## 4. Add the secrets to GitHub

Repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | the token from step 3 |
| `CLOUDFLARE_ACCOUNT_ID` | the account ID from step 2 |

Or with the GitHub CLI: `gh secret set CLOUDFLARE_API_TOKEN` and
`gh secret set CLOUDFLARE_ACCOUNT_ID`.

## 5. Point the site config at your URLs and deploy

Edit `web/site.config.ts`:

```ts
url: "https://featherpix.pages.dev",        // or your custom domain (step 6)
repoUrl: "https://github.com/<you>/featherpix",
```

Also replace `OWNER` in `README.md` (links and clone URL). Commit and push.
The deploy job now publishes to `https://featherpix.pages.dev`. Check:

- `https://featherpix.pages.dev/png-to-webp` (clean URLs work automatically)
- `https://featherpix.pages.dev/sitemap.xml` and `/robots.txt`
- Response headers include `Content-Security-Policy` (DevTools → Network).

## 6. Custom domain (optional)

1. Buy a domain (e.g. a `.app` or `.dev` name; availability varies). Cloudflare
   Registrar sells at cost, and keeping DNS on Cloudflare makes this automatic.
2. Pages project → **Custom domains → Set up a custom domain** → enter it.
   - Domain on Cloudflare DNS: records are created for you.
   - Elsewhere: add a `CNAME` from your domain (or `www`) to
     `featherpix.pages.dev` as instructed.
3. HTTPS certificates are issued automatically (usually minutes).
4. Update `url` in `web/site.config.ts` to the new domain and push, so
   canonical URLs, the sitemap and social cards use it.

## 7. Analytics (optional, privacy-friendly)

No analytics run by default. To count visits and compressed images without
cookies or personal data, choose one:

- **Plausible** (hosted, paid after a trial): add your domain in Plausible, then
  ```ts
  analytics: { provider: "plausible", domain: "your-domain.app" },
  ```
- **Umami** (Umami Cloud free tier, or self-hosted): create a website, then
  ```ts
  analytics: { provider: "umami", websiteId: "…", scriptSrc: "https://cloud.umami.is/script.js" },
  ```

Push. The build injects the script and adds its origin to the CSP
automatically. Custom events: `image_compressed` (props: `format`, `resized`),
`zip_downloaded` (`count`), `compare_opened`. In Plausible, add them under
**Site settings → Goals → Custom event** to see counts.

## 8. After launch: visibility checklist

- **Google Search Console** → add the property → submit `/sitemap.xml`.
- **Bing Webmaster Tools** → import from Search Console.
- Test social cards: paste a URL into the LinkedIn Post Inspector or any
  Open Graph preview tool.
- Run Lighthouse (Chrome DevTools) and <https://securityheaders.com>.
- Record a short demo (screen capture → GIF/WebP) and replace the screenshot
  in `README.md`.

## Rolling back

Cloudflare Pages keeps every deployment: **Pages project → Deployments →
… → Rollback to this deployment**.
