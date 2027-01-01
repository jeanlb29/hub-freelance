# Hub Freelance (app en ligne)

Serveur Cloudflare Worker + base D1. Le front est celui du prototype (`app/`), branché
sur l'API du serveur par `public/shim.js`.

## Mise en route (une seule fois)
1. Compte Cloudflare gratuit → créer un token API (modèle « Edit Cloudflare Workers » + D1).
2. `npx wrangler d1 create hub-freelance` → copier l'id dans `wrangler.toml`.
3. Secrets : `npx wrangler secret put APP_PASSWORD`, `SESSION_SECRET`, `EB_APP_ID`, `EB_PRIVATE_KEY`
   (et `ANTHROPIC_API_KEY` pour lire les captures).
4. Dépôt GitHub : secrets `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID` → chaque push sur
   `main` déploie.
5. Enable Banking : créer une application (mode restreint, comptes personnels), URL de retour
   `https://<ton-worker>.workers.dev/api/bank/callback`, puis relier ton compte Shine depuis
   l'onglet Banque du Hub. L'accord est à renouveler tous les ~180 jours.

## API
- `POST /api/login` · `GET|PUT|DELETE /api/db/<collection>/<id>`
- `POST /api/bank/connect` · `GET /api/bank/callback` · `POST /api/bank/sync` · `GET /api/bank/status`
- `GET /api/transactions` · `PATCH /api/transactions/<id>` (rapprochement facture)
- `POST /api/read-invoice` (capture → champs de facture)
- Pages publiques : `/confidentialite.html`, `/conditions.html` (demandées par Enable Banking)
- Cron quotidien 6 h UTC : récupération des virements.
