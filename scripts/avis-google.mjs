// Récupère les avis Google de la fiche de l'entreprise pendant le build.
// Variables (à définir dans Cloudflare, en « Secret » pour la clé) :
//   GOOGLE_PLACES_API_KEY : clé API Google Cloud (API Places activée)
// Sans ces variables, ou en cas d'erreur, le fichier précédent est conservé
// et le build continue : le site ne doit jamais échouer à cause des avis.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const FICHIER = 'src/data/avis-google.json';
const cle = process.env.GOOGLE_PLACES_API_KEY?.trim();
// Identifiant public de la fiche (pas une donnée secrète) : valeur par défaut,
// remplaçable par la variable GOOGLE_PLACE_ID si besoin.
const placeId = (process.env.GOOGLE_PLACE_ID || 'ChIJKRSwUX5dBUgRY7TcBqx6bEA').trim();

if (!cle) {
  console.log('[avis-google] Variable GOOGLE_PLACES_API_KEY absente du build : avis Google non mis à jour.');
  process.exit(0);
}
if (!placeId) {
  console.log('[avis-google] Identifiant de fiche absent : avis Google non mis à jour.');
  process.exit(0);
}

try {
  const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=fr`;
  const reponse = await fetch(url, {
    headers: {
      'X-Goog-Api-Key': cle,
      'X-Goog-FieldMask': 'id,displayName,rating,userRatingCount,googleMapsUri,reviews',
    },
  });
  if (!reponse.ok) throw new Error(`HTTP ${reponse.status} : ${(await reponse.text()).slice(0, 300)}`);
  const fiche = await reponse.json();

  const donnees = {
    misAJourLe: new Date().toISOString().slice(0, 10),
    note: fiche.rating ?? null,
    nombre: fiche.userRatingCount ?? null,
    lien: fiche.googleMapsUri ?? '',
    avis: (fiche.reviews ?? [])
      .filter((a) => a.text?.text || a.originalText?.text)
      .map((a) => ({
        auteur: a.authorAttribution?.displayName ?? 'Client Google',
        note: a.rating ?? null,
        texte: a.text?.text ?? a.originalText?.text ?? '',
        quand: a.relativePublishTimeDescription ?? '',
        date: a.publishTime ?? '',
        photo: a.authorAttribution?.photoUri ?? '',
      })),
  };

  mkdirSync(dirname(FICHIER), { recursive: true });
  writeFileSync(FICHIER, JSON.stringify(donnees, null, 2) + '\n');
  console.log(`[avis-google] ${donnees.avis.length} avis enregistrés (note ${donnees.note}).`);
} catch (erreur) {
  console.warn(`[avis-google] Échec, avis précédents conservés : ${erreur.message}`);
  if (!existsSync(FICHIER)) writeFileSync(FICHIER, JSON.stringify({ avis: [] }, null, 2) + '\n');
}
