// Délivre au navigateur un jeton d'envoi (Vercel Blob, envoi direct depuis le navigateur).
// Règles : chemin apps/<24 caractères aléatoires>/app.zip, .zip seulement, 50 Mo max,
// effacement automatique 1 jour après l'envoi (ttlDays).
import { handleUpload } from '@vercel/blob/client';

export const MAX_BYTES = 50 * 1024 * 1024;

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'Requête invalide' }, { status: 400 }); }
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^apps\/[a-z0-9]{24}\/app\.zip$/.test(pathname)) throw new Error('Chemin refusé');
        return {
          allowedContentTypes: ['application/zip'],
          maximumSizeInBytes: MAX_BYTES,
          addRandomSuffix: false,
          allowOverwrite: false,
          ttlDays: 1,
          validUntil: Date.now() + 10 * 60 * 1000,
        };
      },
    });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: e.message || String(e) }, { status: 400 });
  }
}
