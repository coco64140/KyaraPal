/**
 * Relais Cloudflare Worker minimal pour #drop communautaire (KyaraPal).
 * Permet à tous les membres de poster leurs drops dans #drop sans jamais exposer l'URL secrète du Webhook.
 *
 * Secrets requis (wrangler secret put):
 * - DISCORD_WEBHOOK_URL : URL complète du webhook vers votre salon #drop
 * - COMMUNITY_KEY       : (optionnel) clé partagée à saisir dans l'appli si vous voulez restreindre l'accès
 */
export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: cors });

    if (!env.DISCORD_WEBHOOK_URL) {
      return Response.json({ error: 'DISCORD_WEBHOOK_URL non configuré' }, { status: 500, headers: cors });
    }

    if (env.COMMUNITY_KEY) {
      const auth = request.headers.get('Authorization') || '';
      const token = auth.replace(/^Bearer\s+/i, '').trim();
      if (token !== env.COMMUNITY_KEY) {
        return Response.json({ error: 'Clé communauté invalide' }, { status: 401, headers: cors });
      }
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: 'JSON invalide' }, { status: 400, headers: cors });
    }

    const content = typeof body?.content === 'string' ? body.content.slice(0, 1900) : '';
    const rawEmbeds = Array.isArray(body?.embeds) ? body.embeds.slice(0, 1) : [];
    if (!content && rawEmbeds.length === 0) {
      return Response.json({ error: 'Payload vide' }, { status: 400, headers: cors });
    }

    const isAllowedImg = (u) =>
      typeof u === 'string' &&
      (/^https:\/\/(?:s\d+\.)?anilist\.co\//i.test(u) || /^https:\/\/(?:cdn\.)?kyara\.games\//i.test(u)) &&
      !u.includes('cdn.kyara.games/cards/');

    // Sanitize URLs and prevent @everyone/@here mentions from any client
    const safeEmbeds = rawEmbeds.map((e) => {
      const clean = {
        title: typeof e?.title === 'string' ? e.title.slice(0, 256) : undefined,
        url: typeof e?.url === 'string' && e.url.startsWith('https://kyara.games/') ? e.url.slice(0, 256) : undefined,
        description: typeof e?.description === 'string' ? e.description.slice(0, 2000) : undefined,
        color: Number.isFinite(Number(e?.color)) ? Number(e.color) : 0xf43f5e,
        author: e?.author?.name ? { name: String(e.author.name).slice(0, 128) } : undefined,
        fields: Array.isArray(e?.fields)
          ? e.fields.slice(0, 8).map((f) => ({
              name: String(f?.name || 'Info').slice(0, 64),
              value: String(f?.value || '—').slice(0, 256),
              inline: Boolean(f?.inline)
            }))
          : undefined,
        footer: e?.footer?.text ? { text: String(e.footer.text).slice(0, 128) } : undefined,
        timestamp: typeof e?.timestamp === 'string' ? e.timestamp : undefined
      };
      if (isAllowedImg(e?.image?.url)) clean.image = { url: e.image.url };
      if (isAllowedImg(e?.thumbnail?.url)) clean.thumbnail = { url: e.thumbnail.url };
      return clean;
    });

    const resp = await fetch(env.DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: typeof body?.username === 'string' ? body.username.slice(0, 80) : 'KyaraPal ✨',
        content,
        embeds: safeEmbeds,
        allowed_mentions: { parse: ['users'] }
      })
    });

    return Response.json({ ok: resp.ok, status: resp.status }, { status: resp.ok ? 200 : 502, headers: cors });
  }
};
