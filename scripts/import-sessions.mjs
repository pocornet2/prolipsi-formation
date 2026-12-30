// Importe le rapport d'activité (src/data/rapport/*.xlsx, désigné dans « Import des sessions »)
// et met à jour les fiches de session (src/content/sessions/*.yaml) : tout le contenu est
// remplacé par le rapport, modifications manuelles comprises. Les sessions passées ou absentes
// du rapport sont supprimées.
import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import * as XLSX from 'xlsx';

const CONFIG = 'src/content/import-sessions/index.yaml';
const DOSSIER_RAPPORT = 'src/data/rapport';
const DOSSIER_SESSIONS = 'src/content/sessions';
const CAPACITE = 10; // places par session (confirmé)
const LIEU = 'Saint-Nazaire';
// Seules les sessions tenues à cette adresse sont importées (valeur exacte de « Lieu (adresse) » du rapport).
const ADRESSE_RAPPORT = '1 rue Thomas Edison 44600 SAINT NAZAIRE';

// Lien vers la fiche formation selon l'intitulé de la session. Sans correspondance : pas de lien.
const FICHES = [
  [/MAC SAUVETEUR|MAC SST/i, '/formations/mac-sst/', 'MAC SST (maintien et actualisation des compétences)'],
  [/SAUVETEUR SECOURISTE DU TRAVAIL/i, '/formations/sst/', 'Sauveteur Secouriste du Travail (SST) initial'],
  [/PREMIER TEMOIN/i, '/formations/premier-temoin-incendie/', 'Premier témoin incendie'],
  [/Equipier de Premi[eè]re Intervention/i, '/formations/equipier-premiere-intervention/', 'Équipier de première intervention et d’évacuation'],
  [/Habilitation/i, '/formations/habilitation-electrique/', 'Habilitation électrique'],
];

// Nettoie l'intitulé du rapport : retire dates et mention « inter entreprise ».
const nettoyer = (nom) =>
  nom
    .replace(/\s*-?\s*\b(le|du)\s+\d.*$/i, '')
    .replace(/\s+\d{2}\/\d{2}\/\d{4}\s*$/, '')
    .replace(/\s*-?\s*inter[ -]?entreprise\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

const slug = (texte) =>
  texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

// 1. Rapport désigné depuis le back-office
const nomRapport = existsSync(CONFIG)
  ? readFileSync(CONFIG, 'utf8').match(/([^\s'"/]+\.xlsx)/i)?.[1]
  : undefined;
const fichierRapport = nomRapport && `${DOSSIER_RAPPORT}/${nomRapport}`;
if (!fichierRapport || !existsSync(fichierRapport)) {
  console.warn('[sessions] Aucun rapport désigné dans « Import des sessions » : sessions non mises à jour.');
  process.exit(0);
}

// 2. Lecture du rapport (dates en numéros de série Excel, converties sans décalage de fuseau)
const classeur = XLSX.read(readFileSync(fichierRapport), { type: 'buffer' });
const lignes = XLSX.utils.sheet_to_json(classeur.Sheets[classeur.SheetNames[0]], { defval: null, raw: true });
const aujourdhui = new Date().toISOString().slice(0, 10);

const sessions = [];
const vus = new Set();
for (const l of lignes) {
  const serie = Number(l['Date de début de la session']);
  if (!Number.isFinite(serie) || serie <= 0) continue;
  if (String(l['Inter / Intra'] ?? '').trim().toLowerCase() !== 'inter') continue;
  if (String(l['Lieu (adresse)'] ?? '').replace(/\s+/g, ' ').trim() !== ADRESSE_RAPPORT) continue;
  const date = new Date(Math.round((serie - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
  if (date < aujourdhui) continue;

  const nomBrut = String(l['Nom de la session'] ?? '').replace(/\s+/g, ' ').trim();
  const fiche = FICHES.find(([motif]) => motif.test(nomBrut));
  const titre = fiche ? fiche[2] : nettoyer(nomBrut);
  const cle = `${date}-${slug(titre)}`;
  if (vus.has(cle)) continue;
  vus.add(cle);

  const inscrits = Number(l['Apprenants'] ?? 0) || 0;
  const restantes = Math.max(0, CAPACITE - inscrits);
  sessions.push({
    cle,
    titre,
    date,
    lieu: LIEU,
    places: restantes === 0 ? 'complet' : restantes <= 2 ? 'dernieres' : 'disponibles',
    placesRestantes: restantes,
    lien: fiche ? fiche[1] : '',
  });
}

// 3. Remplacement complet des fiches de session
mkdirSync(DOSSIER_SESSIONS, { recursive: true });
for (const f of readdirSync(DOSSIER_SESSIONS)) {
  if (f.endsWith('.yaml')) unlinkSync(`${DOSSIER_SESSIONS}/${f}`);
}
for (const s of sessions) {
  const yaml = [
    `titre: ${JSON.stringify(s.titre)}`,
    `date: ${s.date}`,
    `lieu: ${JSON.stringify(s.lieu)}`,
    `places: ${s.places}`,
    `placesRestantes: ${s.placesRestantes}`,
    `lien: ${JSON.stringify(s.lien)}`,
  ].join('\n');
  writeFileSync(`${DOSSIER_SESSIONS}/${s.cle}.yaml`, yaml + '\n');
}
console.log(`[sessions] ${sessions.length} session(s) à venir importée(s) (fiches remplacées).`);
