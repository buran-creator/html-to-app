// Téléchargement utilisé par la commande Terminal : /i/<id>  →  le .zip de l'app.
// Le fichier est privé dans Vercel Blob ; il n'est servi que pendant 24 h après l'envoi.
import { get, del } from '@vercel/blob';

const DAY = 24 * 60 * 60 * 1000;

export async function GET(request) {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^[a-z0-9]{24}$/.test(id)) return text('Lien invalide.\n', 400);
  const pathname = `apps/${id}/app.zip`;
  let r;
  try { r = await get(pathname, { access: 'private', useCache: false }); } catch (e) { r = null; }
  if (!r || r.statusCode !== 200) return text("Lien expiré ou introuvable : recrée l'app sur le site.\n", 404);
  if (Date.now() - new Date(r.blob.uploadedAt).getTime() > DAY) {
    try { await r.stream.cancel(); } catch {}
    try { await del(pathname); } catch {}
    return text("Lien expiré (plus de 24 h) : recrée l'app sur le site.\n", 410);
  }
  return new Response(r.stream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Length': String(r.blob.size),
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

function text(s, status) {
  return new Response(s, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}
