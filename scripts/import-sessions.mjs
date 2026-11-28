// Importe les sessions à venir depuis le rapport d'activité (src/data/sessions-rapport.xlsx)
// et écrit src/data/sessions.json, lu par le site au build.
// Seules les dates, intitulés, lieu et places restantes sont conservés : les effectifs ne sont pas publiés.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as XLSX from 'xlsx';

// Le rapport est envoyé depuis le back-office (Import des sessions) : le fichier désigné
// dans src/content/import-sessions/index.yaml est lu dans src/data/rapport/.
const CONFIG = 'src/content/import-sessions/index.yaml';
const DOSSIER = 'src/data/rapport';
const trouverRapport = () => {
  if (!existsSync(CONFIG)) return null;
  const nom = readFileSync(CONFIG, 'utf8').match(/([^\s'"\/]+\.xlsx)/i)?.[1];
  return nom && existsSync(`${DOSSIER}/${nom}`) ? `${DOSSIER}/${nom}` : null;
};
const SOURCE = trouverRapport();
const SORTIE = 'src/data/sessions.json';
const CAPACITE = 10; // places par session (confirmé)
const LIEU = 'Saint-Nazaire';

// Lien vers la fiche formation, selon l'intitulé de la session. Sans correspondance : pas de lien.
// Pour une session liée à une fiche, on reprend le titre de la fiche.
const FICHES = [
  [/MAC SAUVETEUR|MAC SST/i, '/formations/mac-sst/', 'MAC SST (maintien et actualisation des compétences)'],
  [/SAUVETEUR SECOURISTE DU TRAVAIL/i, '/formations/sst/', 'Sauveteur Secouriste du Travail (SST) initial'],
  [/PREMIER TEMOIN/i, '/formations/premier-temoin-incendie/', 'Premier témoin incendie'],
  [/Equipier de Premi[eè]re Intervention/i, '/formations/equipier-premiere-intervention/', 'Équipier de première intervention et d’évacuation'],
  [/Habilitation/i, '/formations/habilitation-electrique/', 'Habilitation électrique'],
];

// Nettoie l'intitulé du rapport : retire les dates et la mention « inter entreprise ».
const nettoyer = (nom) =>
  nom
    .replace(/\s*-?\s*\b(le|du)\s+\d.*$/i, '')
    .replace(/\s+\d{2}\/\d{2}\/\d{4}\s*$/, '')
    .replace(/\s*-?\s*inter[ -]?entreprise\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

if (!SOURCE) {
  console.warn('[sessions] Aucun rapport d’activité désigné dans « Import des sessions » : sessions non mises à jour.');
  process.exit(0);
}

const aujourdhui = new Date().toISOString().slice(0, 10);
// Dates lues comme numéros de série Excel, convertis en AAAA-MM-JJ (sans décalage de fuseau).
const classeur = XLSX.read(readFileSync(SOURCE), { type: 'buffer' });
const feuille = classeur.Sheets[classeur.SheetNames[0]];
const lignes = XLSX.utils.sheet_to_json(feuille, { defval: null, raw: true });

const sessions = [];
const vus = new Set();
for (const l of lignes) {
  const serie = Number(l['Date de début de la session']);
  if (!Number.isFinite(serie) || serie <= 0) continue;
  if (String(l['Inter / Intra'] ?? '').trim().toLowerCase() !== 'inter') continue;
  const iso = new Date(Math.round((serie - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
  if (iso < aujourdhui) continue;

  const nomBrut = String(l['Nom de la session'] ?? '').replace(/\s+/g, ' ').trim();
  const fiche = FICHES.find(([motif]) => motif.test(nomBrut));
  const titre = fiche ? fiche[2] : nettoyer(nomBrut);
  const cle = `${iso}|${titre.toLowerCase()}`;
  if (vus.has(cle)) continue;
  vus.add(cle);

  const inscrits = Number(l['Apprenants'] ?? 0) || 0;
  const restantes = Math.max(0, CAPACITE - inscrits);
  const places = restantes === 0 ? 'complet' : restantes <= 2 ? 'dernieres' : 'disponibles';
  sessions.push({
    titre,
    date: iso,
    lieu: LIEU,
    places,
    placesRestantes: restantes,
    lien: fiche ? fiche[1] : '',
  });
}

sessions.sort((a, b) => a.date.localeCompare(b.date));
mkdirSync(dirname(SORTIE), { recursive: true });
writeFileSync(SORTIE, JSON.stringify(sessions, null, 2) + '\n');
console.log(`[sessions] ${sessions.length} session(s) à venir importée(s).`);
