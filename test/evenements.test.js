'use strict';
// L'image lue depuis l'application des événements : la conversion des occurrences, puis le serveur
// de bout en bout contre une fausse application (l'API publique d'un calendrier).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const cal = require('../calendrier.js');

const orga = (nom, principal = true) => ({ id: nom, nom, principal });
const occ = (o) => Object.assign({ evenement: 'e1', titre: 'Essai', debut: '2027-03-10', fin: '2027-03-10', statut: 'confirme',
  regle: null, mensuelle: false, organisateurs: [orga('JaXaJ MC Béarn')] }, o);
const jours = (ev) => ev.jours.map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);

test('une occurrence devient un événement avec tous ses jours', () => {
  const [ev] = cal.depuisOccurrences([occ({ debut: '2027-06-10', fin: '2027-06-12' })], 2027);
  assert.deepStrictEqual(jours(ev), ['2027-06-10', '2027-06-11', '2027-06-12']);
  assert.deepStrictEqual(ev.debuts, [true, false, false]);
  assert.strictEqual(ev.cat, 'JaXaJ MC Béarn', 'le nom de l\'annuaire est l\'étiquette de la légende, sans nom abrégé');
});

test('les occurrences d\'une série sont regroupées, la règle et le rythme conservés', () => {
  const serie = { evenement: 's1', titre: 'Ouverture', regle: '2e vendredi', mensuelle: true };
  const evenements = cal.depuisOccurrences([occ({ ...serie, debut: '2027-01-08', fin: '2027-01-08' }), occ({ ...serie, debut: '2027-02-12', fin: '2027-02-12' })], 2027);
  assert.strictEqual(evenements.length, 1);
  assert.deepStrictEqual(jours(evenements[0]), ['2027-01-08', '2027-02-12']);
  assert.strictEqual(evenements[0].mensuel, true);
  assert.strictEqual(evenements[0].quand, '2e vendredi');
});

test('annulées exclues, jours d\'une autre année écartés', () => {
  assert.deepStrictEqual(cal.depuisOccurrences([occ({ statut: 'annule' })], 2027), []);
  const [ev] = cal.depuisOccurrences([occ({ debut: '2026-12-30', fin: '2027-01-02' })], 2027);
  assert.deepStrictEqual(jours(ev), ['2027-01-01', '2027-01-02']);
});

test('un titre modifié pour une occurrence a sa propre entrée ; l\'organisateur principal donne l\'étiquette', () => {
  const evenements = cal.depuisOccurrences([
    occ({ evenement: 'x', titre: 'Soirée', organisateurs: [orga('JaXaJ MC', false), orga('JaXaJ MC Euskadi')] }),
    occ({ evenement: 'x', titre: 'Soirée spéciale', debut: '2027-04-10', fin: '2027-04-10' })], 2027);
  assert.deepStrictEqual(evenements.map((e) => e.libelle).sort(), ['Soirée', 'Soirée spéciale']);
  assert.strictEqual(evenements.find((e) => e.libelle === 'Soirée').cat, 'JaXaJ MC Euskadi');
});

test('les organisateurs sont par ordre alphabétique : la mère, ses chapitres, puis les autres', () => {
  const evenements = cal.depuisOccurrences([
    occ({ evenement: 'a', titre: 'Club', organisateurs: [orga('JaXaJ MC')] }),
    occ({ evenement: 'b', titre: 'Inconnu', organisateurs: [orga('MC du Nord')] }),
    occ({ evenement: 'c', titre: 'Béarn', organisateurs: [orga('JaXaJ MC Béarn')] })], 2027);
  assert.deepStrictEqual(evenements.map((e) => e.cat), ['JaXaJ MC', 'JaXaJ MC Béarn', 'MC du Nord']);
});

test('le titre de l\'image porte le nom du calendrier, avec les couleurs de la configuration', () => {
  const { svg } = cal.construire({ ...cal.DEFAUT, annee: 2027, couleurs: { 'JaXaJ MC Béarn': '#FFD700' } },
    { occurrences: [occ({})], titre: 'Calendrier JaXaJ MC Béarn' });
  assert.match(svg, />Calendrier JaXaJ MC Béarn 2027</);
  assert.match(svg, /#FFD700/);
});

test('les couleurs de l\'organisateur : la première en fond, les autres en bandes, avec sa couleur de texte', () => {
  const bearn = { ...orga('JaXaJ MC Béarn'), couleurs: ['#FFD700', '#FF0000', '#0000FF'], couleurTexte: '#112233' };
  const { svg } = cal.construire({ ...cal.DEFAUT, annee: 2027, couleurs: { 'JaXaJ MC Béarn': '#ABCDEF' } },
    { occurrences: [occ({ organisateurs: [bearn] })], titre: 'Calendrier JaXaJ MC' });
  assert.match(svg, /fill="#FFD700"/, 'le fond est la première couleur');
  assert.match(svg, /fill="#FF0000"/, 'première bande');
  assert.match(svg, /fill="#0000FF"/, 'deuxième bande');
  assert.doesNotMatch(svg, /#ABCDEF/, 'les couleurs de l\'application l\'emportent sur la configuration');
  assert.match(svg, /fill="#112233">Essai</, 'le texte prend la couleur choisie');
  // Sans couleur dans l'application, la configuration sert encore, sans bande.
  const sans = cal.construire({ ...cal.DEFAUT, annee: 2027, couleurs: { 'JaXaJ MC Béarn': '#ABCDEF' } },
    { occurrences: [occ({})], titre: 'Calendrier JaXaJ MC' }).svg;
  assert.match(sans, /fill="#ABCDEF"/);
  assert.doesNotMatch(sans, /fill="#FF0000"/);
});

test('récurrent : les bandes sont atténuées comme la couleur principale ; le texte voulu doit se lire sur le fond', () => {
  const rouge = { ...orga('JaXaJ MC Béarn'), couleurs: ['#FFFFFF', '#FF0000'], couleurTexte: '#FF0000' };
  const mensuel = occ({ organisateurs: [rouge], regle: '2e vendredi', mensuelle: true });
  const { svg } = cal.construire({ ...cal.DEFAUT, annee: 2027 }, { occurrences: [mensuel], titre: 'Calendrier JaXaJ MC' });
  assert.match(svg, /fill="#FF9999"/, 'la bande est la teinte claire du rouge (case et légende)');
  assert.doesNotMatch(svg, /fill="#FF0000" \/>/, 'pas de bande rouge pleine sur un rendez-vous mensuel');
  assert.match(svg, /fill="#FF0000">Essai</, 'rouge sur blanc : le texte voulu se lit, il est gardé');
  // Un texte voulu illisible sur le fond (blanc sur blanc) est remplacé.
  const blanc = { ...orga('JaXaJ MC Béarn'), couleurs: ['#FFFFFF'], couleurTexte: '#FFFFFF' };
  const illisible = cal.construire({ ...cal.DEFAUT, annee: 2027 }, { occurrences: [occ({ organisateurs: [blanc] })], titre: 'Calendrier JaXaJ MC' }).svg;
  assert.doesNotMatch(illisible, /fill="#FFFFFF">Essai</);
});

test('le liseré facultatif entoure l\'événement, atténué sur un rendez-vous mensuel', () => {
  const ha = { ...orga('JaXaJ MC Béarn'), couleurs: ['#FFFFFF'], couleurTexte: '#FF0000', couleurLiseret: '#0000FF' };
  const unique = occ({ organisateurs: [ha], debut: '2027-03-10', fin: '2027-03-12' });
  const svg = (o) => cal.construire({ ...cal.DEFAUT, annee: 2027 }, { occurrences: [o], titre: 'Calendrier JaXaJ MC' }).svg;
  const bleus = (x) => (x.match(/fill="#0000FF"/g) || []).length;
  // trois jours : deux côtés par jour, le haut du premier, le bas du dernier ; plus la légende (contour, pas un aplat)
  assert.strictEqual(bleus(svg(unique)), 3 * 2 + 1 + 1);
  assert.match(svg(unique), /stroke="#0000FF"/, 'le contour de la légende');
  const sans = svg(occ({ organisateurs: [{ ...ha, couleurLiseret: null }], debut: '2027-03-10', fin: '2027-03-12' }));
  assert.strictEqual(bleus(sans), 0);
  assert.doesNotMatch(sans, /stroke="#0000FF"/);
  // un rendez-vous mensuel : le liseré est éclairci, jamais le bleu plein
  const mensuel = svg(occ({ organisateurs: [ha], regle: '2e vendredi', mensuelle: true }));
  assert.strictEqual(bleus(mensuel), 0);
  assert.match(mensuel, /fill="#9999FF"/);
});

test('rendez-vous mensuel : même texte que les autres événements, la teinte s\'adapte pour qu\'il se lise', () => {
  const euskadi = { ...orga('JaXaJ MC Euskadi'), couleurs: ['#DC241F', '#FFFFFF', '#009543'], couleurTexte: '#FFFFFF' };
  const svg = (o) => cal.construire({ ...cal.DEFAUT, annee: 2027 }, { occurrences: [o], titre: 'Calendrier JaXaJ MC' }).svg;
  const mensuel = svg(occ({ organisateurs: [euskadi], regle: '4e vendredi', mensuelle: true }));
  assert.match(svg(occ({ organisateurs: [euskadi] })), /fill="#FFFFFF">Essai</);
  assert.match(mensuel, /fill="#FFFFFF">Essai</, 'le texte blanc d\'Euskadi, comme sur ses autres événements');
  assert.doesNotMatch(mensuel, /fill="#F1A7A5"/, 'pas la teinte à 60 %, trop claire pour du texte blanc');
  assert.doesNotMatch(mensuel, /fill="#DC241F" \/>/, 'mais plus claire que la couleur pleine');
  // Un texte sombre (le Béarn) garde la teinte claire habituelle.
  const bearn = { ...orga('JaXaJ MC Béarn'), couleurs: ['#FFD700'], couleurTexte: '#000000' };
  assert.match(svg(occ({ organisateurs: [bearn], regle: '2e vendredi', mensuelle: true })), /fill="#FFEF99"/);
});

test('le titre de l\'image est celui du formulaire du calendrier, suivi de l\'année, sans préfixe imposé', () => {
  const svg = cal.construire({ ...cal.DEFAUT, annee: 2027 }, { occurrences: [occ({})], titre: 'Sorties du Béarn, édition spéciale' }).svg;
  assert.match(svg, />Sorties du Béarn, édition spéciale 2027</);
  assert.doesNotMatch(svg, /Calendrier JaXaJ MC/);
});

// ---- le serveur, de bout en bout
function demarrer(config) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'calendrier-'));
  const fichier = path.join(dossier, 'config.json');
  fs.writeFileSync(fichier, JSON.stringify(config));
  const serveur = spawn(process.execPath, [path.join(__dirname, '..', 'serveur.js')], {
    env: { ...process.env, CALENDRIER_CONFIG: fichier, PORT: String(config.port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve) => serveur.stdout.once('data', () => resolve(serveur)));
}

test('le serveur dessine l\'image depuis l\'application des événements', async (t) => {
  const appels = [];
  const api = http.createServer((req, res) => {
    appels.push(req.url);
    const json = (code, corps) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(corps)); };
    if (req.url === '/public/calendriers') return json(200, [{ slug: 'tous', titre: 'Tous' }, { slug: 'bearn', titre: 'Béarn' }]);
    const m = req.url.match(/^\/public\/calendriers\/([a-z-]+)\/occurrences\?annee=(\d{4})$/);
    if (!m || !['tous', 'bearn'].includes(m[1])) return json(404, { detail: 'Calendrier inconnu.' });
    json(200, { calendrier: { slug: m[1], titre: m[1] === 'bearn' ? 'Calendrier JaXaJ MC Béarn' : 'Calendrier JaXaJ MC' }, occurrences: [occ({})] });
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const serveur = await demarrer({ port: 18642, hote: '127.0.0.1', cacheSecondes: 300, largeurPng: 400,
    evenements: { url: `http://127.0.0.1:${api.address().port}/public`, defaut: 'tous' }, reglages: { couleurs: { 'JaXaJ MC Béarn': '#FFD700' } } });
  t.after(() => { serveur.kill(); api.close(); });
  const get = (p) => fetch(`http://127.0.0.1:18642${p}`);

  const tous = await (await get('/calendrier/2027/calendrier.svg')).text();
  assert.match(tous, /Calendrier JaXaJ MC 2027</, 'sans calendrier choisi, pas de nom dans le titre');
  const bearn = await (await get('/calendrier/2027/bearn/calendrier.svg')).text();
  assert.match(bearn, />Calendrier JaXaJ MC Béarn 2027</);
  const png = Buffer.from(await (await get('/calendrier/2027/bearn/calendrier.png')).arrayBuffer());
  assert.strictEqual(png.subarray(1, 4).toString(), 'PNG');

  const inconnu = await get('/calendrier/2027/nexiste-pas/calendrier.png');
  assert.strictEqual(inconnu.status, 404);
  assert.match(await inconnu.text(), /Calendriers : tous, bearn/);
  await get('/calendrier/2027/bearn/calendrier.svg');
  assert.strictEqual(appels.filter((u) => u.includes('/bearn/occurrences')).length, 1, 'relu au plus une fois par période de cache');
});

test('un calendrier à adresse secrète s\'ouvre avec son jeton, sans cache partagé', async (t) => {
  const JETON = 'abcdef0123456789abcdef0123456789';
  const api = http.createServer((req, res) => {
    const json = (code, corps) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(corps)); };
    if (req.url === '/public/calendriers') return json(200, []);
    const m = req.url.match(/^\/public\/calendriers\/prive\/occurrences\?annee=(\d{4})&jeton=([A-Za-z0-9]+)$/);
    if (!m || m[2] !== JETON) return json(404, { detail: 'Calendrier inconnu.' });
    json(200, { calendrier: { slug: 'prive', titre: 'Calendrier JaXaJ MC Privé' }, occurrences: [occ({})] });
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const serveur = await demarrer({ port: 18643, hote: '127.0.0.1', cacheSecondes: 300, largeurPng: 400,
    evenements: { url: `http://127.0.0.1:${api.address().port}/public`, defaut: 'tous' }, reglages: {} });
  t.after(() => { serveur.kill(); api.close(); });
  const get = (p) => fetch(`http://127.0.0.1:18643${p}`);

  const avec = await get(`/calendrier/2027/prive/calendrier.svg?jeton=${JETON}`);
  assert.strictEqual(avec.status, 200);
  assert.match(avec.headers.get('cache-control'), /^private/);
  assert.match(await avec.text(), />Calendrier JaXaJ MC Privé 2027</);
  // Sans jeton, ou avec un autre : le calendrier n'existe pas, même juste après une lecture réussie.
  assert.strictEqual((await get('/calendrier/2027/prive/calendrier.svg')).status, 404);
  assert.strictEqual((await get('/calendrier/2027/prive/calendrier.svg?jeton=faux')).status, 404);
  assert.strictEqual((await get(`/calendrier/2027/prive/calendrier.svg?jeton=${JETON.replace('a', 'b')}`)).status, 404);
});
