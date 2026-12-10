# Relais Communautaire `#drop` (Cloudflare Worker gratuit)

Ce mini-relais permet à **tous les membres de ton serveur Discord** de partager automatiquement leurs drops depuis KyaraPal dans ton salon `#drop`, **sans avoir les droits admin** ni connaître l'URL privée de ton Webhook.

## Déploiement en 2 minutes (0 €/mois — Cloudflare Workers Free)

1. **Créer le Webhook dans ton salon Discord `#drop`** :
   - Paramètres du salon `#drop` → *Intégrations* → *Webhooks* → *Nouveau webhook* → **Copier l'URL du webhook**.

2. **Configurer et déployer le Worker** :
   ```bash
   cd discord-relay
   npx wrangler login
   npx wrangler secret put DISCORD_WEBHOOK_URL   # colle l'URL du webhook #drop
   # (Optionnel) protéger l'accès avec un code membre :
   # npx wrangler secret put COMMUNITY_KEY
   npx wrangler deploy
   ```

3. **Partager l'URL avec ta communauté** :
   - Donne l'URL `https://kyara-drops-relay.<ton-sous-domaine>.workers.dev/drop` à tes membres.
   - Dans **KyaraPal → Discord → Salon communautaire #drop (Relais)**, chacun colle cette URL (et le code éventuel) et personnalise son pseudo + son message !
