# Focus

A personal, offline-first PWA that shows what to do today and what to do first. Data stays on the
device (IndexedDB); nothing is sent anywhere.

## Develop

Node 22 LTS and pnpm.

```
pnpm install
pnpm dev
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e
```

## Deploy

The site is a static build hosted on Vercel's free Hobby plan.
Live: https://focus-eta-one.vercel.app

```
VERCEL_TOKEN=<token> pnpm deploy:vercel
```

Create the token at https://vercel.com/account/tokens. The first run creates the `focus` project
(override with `VERCEL_PROJECT`); each run also makes the project public, since a phone cannot install behind Vercel sign-in. Later runs redeploy it. The command prints the production URL.
Never commit the token.

Check a deployment in headless Chromium (loads, installable manifest, service worker, works offline):

```
pnpm check:live https://your-site.vercel.app
```

## Install on your phone

1. **iPhone (Safari):** open the site, tap Share, then **Add to Home Screen**.
2. **Android (Chrome):** open the site, tap the menu, then **Install app**.

It works offline after the first visit.
