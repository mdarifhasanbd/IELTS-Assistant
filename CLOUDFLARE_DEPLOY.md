# Deploying Albion IELTS Studio to Cloudflare Pages

Your app includes both an Express server (`server.ts`) for local/AI Studio runtime and a matching Cloudflare Pages Function (`functions/api/[[path]].ts`) so you can publish directly to Cloudflare Pages.

## 1. Build Settings in Cloudflare Pages
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Compatibility flag:** Enable `nodejs_compat` under **Settings > Functions > Compatibility flags** (required by `@google/genai`).

## 2. Environment Variables (Secrets)
In your Cloudflare Pages project dashboard under **Settings > Environment variables**:
- Add `GEMINI_API_KEY` (encrypted secret) with your Gemini API key.

## 3. Firebase Auth Authorized Domain
If you use Google Sign-In on your `*.pages.dev` or custom domain:
1. Open Firebase Console -> **Authentication > Settings > Authorized domains**.
2. Add your Cloudflare Pages domain (e.g., `albion-ielts.pages.dev`).
3. You can also continue using the app offline/locally in browser storage without signing in.
