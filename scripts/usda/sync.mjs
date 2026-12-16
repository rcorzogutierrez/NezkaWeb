// Downloads the last weeks of the Miami terminal market reports from USDA MyMarketNews and saves
// one document per report in Firestore (`usdaMarket/fruits`, `usdaMarket/vegetables`), which the
// "Mercado USDA" page reads. Run daily by .github/workflows/usda.yml.
//
// Needs USDA_API_KEY (personal MyMarketNews key) and Google credentials that can write to
// Firestore (GOOGLE_APPLICATION_CREDENTIALS). DRY_RUN=1 prints a summary and writes nothing.

import { writeFileSync } from 'node:fs';
import { DAYS, REPORTS, buildReport, rowsOf } from './parse.mjs';

const BASE = 'https://marsapi.ams.usda.gov/services/v1.2/reports';
const PROJECT = process.env.FIREBASE_PROJECT ?? 'nezka-web';
const key = process.env.USDA_API_KEY?.trim();
const dryRun = process.env.DRY_RUN === '1';

if (!key) {
  console.error('Falta USDA_API_KEY.');
  process.exit(1);
}

const auth = 'Basic ' + Buffer.from(`${key}:`).toString('base64');

function mdY(date) {
  return `${String(date.getUTCMonth() + 1).padStart(2, '0')}/${String(date.getUTCDate()).padStart(2, '0')}/${date.getUTCFullYear()}`;
}

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { Authorization: auth, Accept: 'application/json' } });
    if (res.ok) return res.json();
    if (attempt >= 3 || res.status < 500) {
      throw new Error(`USDA respondió ${res.status} para ${url.replace(BASE, '')}`);
    }
    await new Promise((r) => setTimeout(r, attempt * 5000));
  }
}

/** The report's rows from the first URL form that returns any (the API has a few). */
async function fetchRows(report) {
  const end = new Date();
  const start = new Date(end.getTime() - (DAYS + 15) * 86_400_000);
  const range = encodeURIComponent(`report_begin_date=${mdY(start)}:${mdY(end)}`);
  const urls = [
    `${BASE}/${report.slug}/Report%20Details?q=${range}`,
    `${BASE}/${report.slug}?q=${range}&allSections=true`,
    `${BASE}/${report.slug}/Report%20Details?lastDays=${DAYS + 15}`,
  ];
  for (const url of urls) {
    try {
      const rows = rowsOf(await get(url));
      console.log(`${report.name}: ${rows.length} filas de ${url.replace(BASE, '')}`);
      if (rows.length) {
        console.log(`  campos: ${Object.keys(rows[0]).join(', ')}`);
        return rows;
      }
    } catch (e) {
      console.log(`${report.name}: ${e.message}`);
    }
  }
  return [];
}

const docs = [];
for (const report of REPORTS) {
  const doc = buildReport(report, await fetchRows(report));
  console.log(
    `${report.name}: ${doc.lines.length} líneas, ${doc.dates.length} días, último ${doc.reportDate}`,
  );
  if (doc.lines.length) docs.push([report.id, doc]);
}

if (!docs.length) {
  console.error('USDA no devolvió precios. No se guardó nada.');
  process.exit(1);
}
const missing = REPORTS.filter((r) => !docs.some(([id]) => id === r.id)).map((r) => r.name);

if (dryRun) {
  writeFileSync('usda-dry-run.json', JSON.stringify(Object.fromEntries(docs), null, 1));
  console.log('DRY_RUN: guardado en usda-dry-run.json, nada en Firestore.');
} else {
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  initializeApp({ credential: applicationDefault(), projectId: PROJECT });
  const db = getFirestore();
  for (const [id, doc] of docs) {
    await db.doc(`usdaMarket/${id}`).set({ ...doc, fetchedAt: FieldValue.serverTimestamp() });
    console.log(`Guardado usdaMarket/${id}.`);
  }
}

if (missing.length) {
  // The other report was saved; the run turns red so the gap is seen.
  console.error(`Sin precios de: ${missing.join(', ')}.`);
  process.exit(1);
}
