import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { api } from './api/routes.js';
import { now, fmtDay, fmtClock, SIM_MODE } from './sim/time.js';
import { buildingIssues } from './fdd/engine.js';
import { carbon } from './analytics/energy.js';
import { sustainabilityExtra, siteFindings } from './analytics/site.js';

const app = express();
app.use(express.json());
app.use('/api', api);

// Serve the built web app in production.
const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = [path.resolve(here, '../../web/dist'), path.resolve(here, '../web/dist')].find(p => fs.existsSync(p));
if (webDist) {
  app.use(express.static(webDist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  const t = now();
  console.log(`Calypsion FDD API on http://localhost:${port} · sim ${SIM_MODE} · ${fmtDay(t)} ${fmtClock(t)}${webDist ? ' · serving web/dist' : ''}`);
  // Warm caches in the background so the first page load is fast.
  setTimeout(() => { const s = Date.now(); buildingIssues(now()); carbon(now()); sustainabilityExtra(now()); siteFindings(now()); console.log(`warm-up done in ${Date.now() - s} ms`); }, 10);
});
