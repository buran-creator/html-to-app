// Nettoyage quotidien (cron Vercel) : efface les apps envoyées il y a plus de 24 h.
// Filet de sécurité : chaque fichier a déjà une durée de vie d'un jour (ttlDays: 1).
import { list, del } from '@vercel/blob';

const DAY = 24 * 60 * 60 * 1000;

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Non autorisé', { status: 401 });
  }
  let cursor, removed = 0, kept = 0;
  do {
    const page = await list({ prefix: 'apps/', cursor, limit: 1000 });
    const old = page.blobs.filter((b) => Date.now() - new Date(b.uploadedAt).getTime() > DAY);
    if (old.length) await del(old.map((b) => b.url));
    removed += old.length;
    kept += page.blobs.length - old.length;
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return Response.json({ removed, kept });
}
