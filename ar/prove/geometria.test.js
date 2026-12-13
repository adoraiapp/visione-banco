// Prove delle funzioni pure della Visione AR.  Uso:  QRCODE_PATH=…/node_modules/qrcode node --test ar/prove/*.test.js
// Ogni controllo è scritto UNA volta in `controlli(G, D)`; poi:
//  - sul codice vero deve dare ZERO errori;
//  - su ogni GUASTO FINTO (una funzione rotta apposta) deve dare ALMENO un errore:
//    così si vede che le prove diventano rosse se la cosa promessa si toglie.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const G0 = require("../geometria.js");
const D0 = require("../dati.js");

const vicino = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const vicinoV = (a, b, e = 1e-6) => a.length === b.length && a.every((v, i) => vicino(v, b[i], e));

// proiezione prospettica come quella di WebXR (colonna)
function prospettiva(fovy, aspetto, vicinoPiano, lontano) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (vicinoPiano - lontano);
  return [f / aspetto, 0, 0, 0, 0, f, 0, 0, 0, 0, (lontano + vicinoPiano) * nf, -1, 0, 0, 2 * lontano * vicinoPiano * nf, 0];
}
const IDENTITA = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function controlli(G, D) {
  const errori = [];
  const ok = (cond, msg) => { if (!cond) errori.push(msg); };
  const P = prospettiva(Math.PI / 3, 0.5, 0.1, 100);

  // 1. pixel → NDC: l'alto dell'immagine è y = +1
  ok(vicinoV(G.pixelANdc(0, 0, 100, 200), [-1, 1]), "pixel (0,0) deve essere NDC (-1,+1)");
  ok(vicinoV(G.pixelANdc(100, 200, 100, 200), [1, -1]), "pixel in basso a destra deve essere NDC (+1,-1)");

  // 2. raggio dal centro: guarda in -Z (vista WebXR), parte dalla fotocamera
  const posa = G.matriceDaPosa([1, 1.5, 2], [0, 0, 0, 1]);
  const r = G.raggioDaNdc([0, 0], P, posa);
  ok(r && vicinoV(r.origine, [1, 1.5, 2]) && vicinoV(r.direzione, [0, 0, -1]), "il raggio del centro deve andare dritto in -Z");
  const rAlto = G.raggioDaNdc([0, 0.9], P, posa);
  ok(rAlto && rAlto.direzione[1] > 0.1, "un punto in alto nell'immagine deve dare un raggio che sale");

  // 3. andata e ritorno: punto → schermo → raggio → ripassa dal punto
  const p = [1.4, 1.2, -1.5];
  const vista = G.inverti(posa);
  const s = G.proiettaSuSchermo(p, vista, P, 400, 800);
  ok(s.davanti && s.dentro, "un punto davanti deve risultare davanti e dentro lo schermo");
  const r2 = G.raggioDaNdc(G.pixelANdc(s.x, s.y, 400, 800), P, posa);
  const v = G.diff(p, r2.origine), t = G.punto(v, r2.direzione);
  const piede = G.somma(r2.origine, G.scala(r2.direzione, t));
  ok(G.lunghezza(G.diff(piede, p)) < 1e-6, "proiezione e raggio devono essere l'una l'inversa dell'altro");
  const dietro = G.proiettaSuSchermo([1, 1.5, 5], vista, P, 400, 800);
  ok(!dietro.davanti, "un punto dietro alla fotocamera deve risultare dietro");
  const b = G.aBordo(dietro, 400, 800, 20);
  ok(b.aBordo && b.x >= 20 && b.x <= 380 && b.y >= 20 && b.y <= 780, "un punto dietro va disegnato sul bordo, dentro lo schermo");

  // 4. normale del cartello: orizzontale, verso chi guarda, SOLO da un muro affidabile
  const n1 = G.normaleCartello([0, 0, -1], [0, 1.5, 0], [0, 1.6, 3]);
  ok(n1.fonte === "piano" && n1.n && vicinoV(n1.n, [0, 0, 1]), "la normale del muro va girata verso chi guarda");
  const n2 = G.normaleCartello([0, 1, 0], [0, 1.5, 0], [3, 1.6, 0]);
  ok(n2.n === null && n2.fonte === "nessun-muro", "su un piano orizzontale: niente piazzola");
  const n3 = G.normaleCartello(null, [0, 1.5, 0], [0, 1.6, -2]);
  ok(n3.n === null, "pilastro/palo (nessun piano): niente piazzola, mai inventata");
  const storto = [Math.sin(0.35), Math.cos(0.35), 0]; // 20° fuori dalla verticale... normale inclinata di 70° dall'orizzontale
  ok(G.normaleCartello(storto, [0, 1.5, 0], [3, 1.6, 0]).n === null, "cartello storto: niente piazzola");
  const quasi = [Math.cos(0.1), Math.sin(0.1), 0]; // 5,7° dall'orizzontale: muro buono
  ok(G.normaleCartello(quasi, [0, 1.5, 0], [3, 1.6, 0]).n !== null, "muro quasi verticale (6°): piazzola sì");

  // 5. pavimento: ordine delle fonti
  ok(G.scegliPavimento({ yCartello: 1.5, hitGiu: 0.02, pianiOrizzontali: [-0.1], localFloor: true }).fonte === "hit-test in giù", "l'hit-test in giù vince");
  ok(G.scegliPavimento({ yCartello: 1.5, pianiOrizzontali: [0.8, -0.05], localFloor: true }).y === -0.05, "il piano più basso sotto al cartello");
  ok(G.scegliPavimento({ yCartello: 1.5, pianiOrizzontali: [1.4], localFloor: true }).fonte === "local-floor", "un piano troppo alto non è il pavimento");
  ok(G.scegliPavimento({ yCartello: 1.5 }).y === null, "senza pavimento trovato: niente (mai una stima): «Inquadra il pavimento»");
  ok(G.scegliPavimento({ yCartello: 1.5, hitGiu: 1.45 }).y === null, "un «pavimento» 5 cm sotto al cartello non vale");

  // 6. il recinto 4×4: davanti al cartello, centrato di lato
  const rec = G.creaRecinto([2, 1.5, 0], [0, 0, 1], 0, 4, 4);
  ok(vicinoV(rec.centro, [2, 0, 2]), "il centro del recinto 4×4 è 2 m davanti al cartello, sul pavimento");
  const pos = (x, z) => G.posizioneNelRecinto(rec, [x, 0.7, z], 0.15).esito;
  ok(pos(2, 2) === "dentro", "il centro è dentro");
  ok(pos(3.7, 3.7) === "dentro", "vicino all'angolo ma oltre la fascia: dentro");
  ok(pos(2, -1) === "fuori", "dietro al cartello è fuori");
  ok(pos(2, 4.5) === "fuori", "oltre i 4 m è fuori");
  ok(pos(4.1, 2) === "confine", "10 cm fuori dal lato: confine");
  ok(pos(3.9, 2) === "confine", "10 cm dentro dal lato: confine");
  ok(pos(2, 0.05) === "confine", "a 5 cm dal muro: confine");
  ok(pos(4.3, 2) === "fuori", "30 cm fuori: fuori");
  const rec2x3 = G.creaRecinto([0, 1.5, 0], [1, 0, 0], 0, 2, 3);
  ok(G.posizioneNelRecinto(rec2x3, [2.5, 0, 0], 0.15).esito === "dentro" && G.posizioneNelRecinto(rec2x3, [0.5, 0, 1.5], 0.15).esito === "fuori",
    "le misure si cambiano (2 di larghezza × 3 di profondità)");

  // 7. lo stato del pallino (fascia 0,15 per i conti qui sotto)
  const recinti = { 53: rec, 54: G.creaRecinto([10, 1.5, 0], [0, 0, 1], 0, 4, 4) };
  const st = (sp, p, r, o) => G.statoPezzo(sp, p, r, Object.assign({ fascia: 0.15 }, o)).stato;
  ok(st(53, [2, 0.5, 2], recinti) === "verde", "dentro il SUO recinto: verde");
  ok(st(54, [2, 0.5, 2], recinti) === "rosso", "dentro il recinto di un ALTRO: rosso");
  ok(st(53, [6, 0.5, 2], recinti) === "rosso", "fuori dal suo recinto: rosso");
  ok(st(53, [4.05, 0.5, 2], recinti) === "giallo", "sul confine: giallo, da confermare");
  ok(st(53, [2, 0.5, 2], { 54: recinti[54] }) === "cobalto", "recinto suo non ancora visto: cobalto");
  ok(st(53, [10, 0.5, 2], { 54: recinti[54] }) === "rosso", "suo non visto ma dentro quello di un altro: rosso");
  ok(st(null, [2, 0.5, 2], recinti) === "grigio", "non in tabella: grigio");
  ok(G.statoPezzo(53, [2, 0.5, 2], recinti, { fascia: 0.15 }).segno === "✓" && G.statoPezzo(54, [2, 0.5, 2], recinti, { fascia: 0.15 }).segno === "!", "verde ha ✓, rosso ha !");
  ok(G.statoPezzo(53, [4.25, 0.5, 2], recinti).stato === "giallo", "la fascia di base è 30 cm (25 cm fuori: ancora giallo)");
  // (critico 1) piazzole sovrapposte: mai verde
  const sovrapposti = { 53: rec, 54: G.creaRecinto([4, 1.5, 0], [0, 0, 1], 0, 4, 4) };
  ok(st(53, [3, 0.5, 2], sovrapposti) === "giallo", "dentro due piazzole sovrapposte: giallo, mai verde");
  ok(st(54, [3, 0.5, 2], sovrapposti) === "giallo", "dentro due piazzole sovrapposte (l'altro): giallo");
  // (critico 3) profondità incerta: niente verde né rosso
  ok(st(53, [2, 0.5, 2], recinti, { profonditaIncerta: true }) === "giallo", "profondità incerta: giallo");
  ok(st(54, [2, 0.5, 2], recinti, { profonditaIncerta: true }) === "giallo", "profondità incerta anche sul rosso: giallo");
  ok(G.confrontaProfondita(1.0, 2.4, 0.25).incerta === true, "QR dice 1 m, hit-test 2,4 m (pavimento dietro): incerta");
  ok(G.confrontaProfondita(1.0, 1.1, 0.25).incerta === false, "differenza di 10 cm: d'accordo");
  ok(G.confrontaProfondita(1.0, null).incerta === true, "(N66) hit-test che non risponde: incerta, mai verde");
  // (critico 4) tracciamento perso: grigio, zero verdi
  ok(st(53, [2, 0.5, 2], recinti, { tracciato: false }) === "grigio", "tracciamento perso: grigio");
  // (critico 2) la stima d'errore
  const e = G.stimaErrore({ profondita: 4, gradi: 3 });
  ok(Math.abs(e.orientamento - 0.2096) < 0.001 && Math.abs(e.totale - 0.30) < 0.005, "3° a 4 m ≈ 21 cm; totale ≈ 30 cm");

  // (N64) i cartelli vicini
  const letti = { 53: { pos: [2, 1.5, 0], haPiazzola: true } };
  ok(G.viciniMancanti(53, rec, letti, [53, 54], 4.3).join() === "54", "il 54 mai inquadrato: manca");
  ok(G.viciniMancanti(53, rec, { ...letti, 54: { pos: [30, 1.5, 0], haPiazzola: false } }, [53, 54], 4.3).length === 0, "il 54 visto lontano (oltre 4 m + fascia): a posto");
  ok(G.viciniMancanti(53, rec, { ...letti, 54: { pos: [6, 1.5, 0], haPiazzola: false } }, [53, 54], 4.3).join() === "54", "il 54 vicino ma senza piazzola: manca");
  ok(G.viciniMancanti(53, rec, { ...letti, 54: { pos: [6, 1.5, 0], haPiazzola: true } }, [53, 54], 4.3).length === 0, "il 54 vicino con la sua piazzola: a posto (conta nelle sovrapposte)");
  ok(st(53, [2, 0.5, 2], recinti, { viciniMancanti: ["54"] }) === "giallo", "vicini non controllati: giallo, mai verde");
  ok(st(54, [2, 0.5, 2], recinti, { viciniMancanti: ["55"] }) === "rosso", "i vicini non cambiano un rosso");
  // (critico giro 12) la grandezza del QR: 45 / 49 / 49 ridotto
  const l45 = G.latiQr62(45), l49 = G.latiQr62(49);
  ok(l45.decimi.pieno === 315 && l49.decimi.pieno === 343 && l49.decimi.ridotto === 294, "decimi di mm: 45 → 315, 49 → 343, 49 ridotto → 294 (come etichetta-62-nuova.ts)");
  ok(vicino(l45.pieno, 30.48, 0.01) && vicino(l49.pieno, 33.19, 0.01) && vicino(l49.ridotto, 29.04, 0.01), "stampati a 300 dpi: 30,48 / 33,19 / 29,04 mm");
  ok(vicino(D.PEZZI.FINTO0001.latoMm, l45.pieno, 0.01) && vicino(D.PEZZI.FINTO0101.latoMm, l49.pieno, 0.01), "le etichette finte usano il loro lato vero");
  ok(G.erroreCedimento(1, l49) > 0.2 && G.erroreCedimento(1, l49) < 0.3, "cedimento ignoto: caso peggiore a 1 m ≈ 25 cm");
  ok(st(53, [2, 0.5, 2], recinti, { latoIgnoto: true }) === "giallo", "grandezza del QR non riconosciuta (vecchia 100×70): giallo");
  ok(st(53, [3.8, 0.5, 2], recinti, { fasciaExtra: 0.2 }) === "giallo", "l'errore del cedimento allarga la fascia");

  // (N69) la domanda sui vicini
  ok(G.viciniDaControllare("no", ["54"]).length === 0, "risposta NO: i verdi si accendono");
  ok(G.viciniDaControllare("si", ["54"]).join() === "54" && G.viciniDaControllare("nonso", ["54"]).join() === "54", "SÌ / NON SO: restano da controllare");
  ok(G.viciniDaControllare("si", []).length === 0, "SÌ, ma i loro cartelli letti: a posto");
  ok(G.viciniDaControllare(null, []).length === 1, "senza risposta: giallo anche se non manca nessuno");
  // (N73) verde dichiarato
  ok(G.tipoVerde("no", ["54"]) === "dichiarato", "verde acceso solo dal NO: ✓ dichiarato");
  ok(G.tipoVerde("si", []) === "pieno" && G.tipoVerde("no", []) === "pieno", "vicini letti davvero: verde pieno");
  ok(G.tipoVerde("nonso", ["54"]) === null, "NON SO con vicini mancanti: niente verde");
  // (W) lato incerto −15 % / +6 %: caso peggiore
  ok(vicino(G.erroreLato(2), 0.3), "a 2 m il lato incerto vale 30 cm di fascia in più");
  // (X) jsQR
  ok(G.versioneDaJsqr({ version: 7 }).versione === 7 && G.versioneDaJsqr(null).punteggio === 0, "jsQR: versione letta / non letta");
  ok(!G.controllaVersione(7, G.versioneDaJsqr(null)).ok, "jsQR non legge il ritaglio: giallo");
  const rt = G.ritaglioQr([{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }, { x: 100, y: 200 }], 1000, 1000);
  ok(rt.x === 85 && rt.w === 130, "il ritaglio tiene il 15 % di bianco attorno");
  ok(G.ritaglioQr([{ x: 2, y: 2 }, { x: 50, y: 2 }, { x: 50, y: 50 }, { x: 2, y: 50 }], 40, 40).w === 40, "il ritaglio non esce dall'immagine");
  // (N70) serie
  ok(G.testoSerie(3, 10) === "3 di 10 viste" && G.testoSerie(2, null) === "2 di ? viste", "serie: «3 di 10 viste»");
  // (N72) la versione del QR
  ok(G.controllaVersione(7, { versione: 7, punteggio: 1 }).ok, "versione vista = attesa: a posto");
  ok(!G.controllaVersione(7, { versione: 8, punteggio: 1 }).ok, "versione diversa: non torna");
  ok(!G.controllaVersione(7, { versione: 7, punteggio: 0.6 }).ok, "versione vista male: non verificata");
  ok(st(53, [2, 0.5, 2], recinti, { versioneNonTorna: "non torna" }) === "giallo", "versione che non torna: giallo");
  const omo = G.omografiaQuadrato([{ x: 10, y: 10 }, { x: 110, y: 20 }, { x: 100, y: 120 }, { x: 0, y: 100 }]);
  ok(vicino(omo(1, 1).x, 100) && vicino(omo(1, 1).y, 120) && vicino(omo(0, 1).x, 0), "l'omografia porta gli angoli dove devono");

  // 8. le letture uguali si uniscono (solo entro la soglia)
  ok(G.unisciLettura([], { pos: [0, 0, 0] }).azione === "nuovo", "testo mai visto: nuovo");
  ok(G.unisciLettura([{ pos: [0, 0, 0], distanzaLettura: 1 }], { pos: [0.2, 0, 0], distanzaLettura: 1 }, 0.6).azione === "tieni", "stesso punto: si tiene, non si ripete");
  ok(G.unisciLettura([{ pos: [0, 0, 0], distanzaLettura: 3 }], { pos: [0.1, 0, 0], distanzaLettura: 1 }, 0.6).azione === "sostituisci", "letto da molto più vicino: si migliora");
  ok(G.unisciLettura([{ pos: [0, 0, 0], distanzaLettura: 1 }], { pos: [2, 0, 0], distanzaLettura: 1 }, 0.6).azione === "altro-punto", "(critico 5) stesso testo a 2 m: un ALTRO pallino");
  ok(G.coloreSerie(["verde", "rosso", "verde"]) === "rosso" && G.coloreSerie(["verde", "verde"]) === "verde" && G.coloreSerie(["verde", "cobalto"]) === "cobalto",
    "(critico 5) una serie senza n= ha un colore solo, il più prudente");
  ok(st(53, [2, 0.5, 2], recinti, { doppio: true }) === "giallo", "codice unico visto in due punti: giallo");
  const q = (x, l) => [{ x, y: 0 }, { x: x + l, y: 0 }, { x: x + l, y: l }, { x, y: l }];
  const due = G.togliDoppioni([{ testo: "A", angoli: q(0, 10) }, { testo: "A", angoli: q(50, 30) }, { testo: "B", angoli: q(0, 5) }]);
  ok(due.length === 2 && due.find((l) => l.testo === "A").angoli[0].x === 50, "lo stesso QR due volte nello stesso fotogramma conta una volta (il più grande)");

  // 8-bis. la profondità dal QR (stima principale)
  const sbieco = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 100 }]; // inclinato: un lato accorciato
  ok(G.latoApparentePx(sbieco) === 100, "di sbieco vale il lato più lungo");
  ok(vicino(G.focalePx(P, 800), P[5] * 400), "focale in pixel dagli intrinseci");
  ok(vicino(G.distanzaDaLato(G.latoApparentePx(q(0, 30.48)), 0.03048, 1000, 1), 1, 1e-9), "QR da 30,48 mm a 30,48 px con f = 1000: 1 m");

  // 9. il verso dell'immagine AR
  ok(G.areaFirmata(q(0, 10)) > 0, "angoli in senso orario (y in giù): area positiva");
  const specchio = q(0, 10).map((a) => ({ x: -a.x, y: a.y }));
  ok(G.decidiVerso(null, [{ angoli: specchio }], [{ angoli: q(0, 10) }]) === "B", "se A è a specchio e B è dritto: B");
  ok(G.decidiVerso(null, [], []) === null, "senza letture il verso resta da decidere");
  ok(G.decidiVerso("A", [], [{ angoli: q(0, 10) }]) === "A", "un verso fissato non cambia");

  // 10. distanza dalla grandezza del QR
  ok(vicino(G.distanzaDaLato(100, 0.17, 1000, 1), 1.7), "QR di 17 cm a 100 px con f = 1000 px: 1,7 m");
  ok(G.distanzaDaLato(0, 0.17, 1000, 1) === null, "lato zero: niente stima");

  // 12. (prova vera del 13/12) CAMERA NOTA, QR SUL MURO A 1,3 m: il punto 3D cade SUL QR
  {
    const w = 863, h = 1920, fovy = (65 * Math.PI) / 180;
    const Pc = prospettiva(fovy, w / h, 0.1, 100);
    const q = (asse, ang) => { const s2 = Math.sin(ang / 2); return [asse[0] * s2, asse[1] * s2, asse[2] * s2, Math.cos(ang / 2)]; };
    const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
    const posa1 = G.matriceDaPosa([0.3, 1.45, 2.9], qm(q([0, 1, 0], 0.17), q([1, 0, 0], 0.14)));
    const posa2 = G.matriceDaPosa([0.32, 1.5, 2.9], qm(q([0, 1, 0], 0.17), q([1, 0, 0], 0.2)));
    const centro = [0, 1.3, 0], L2 = 0.075; // QR di 150 mm sul muro z = 0, faccia verso +z
    const angoliVeri = (posa) => [[-L2, L2], [L2, L2], [L2, -L2], [-L2, -L2]].map(([dx, dy]) => {
      const pr = G.proiettaSuSchermo([centro[0] + dx, centro[1] + dy, 0], G.inverti(posa), Pc, w, h);
      return { x: pr.x, y: pr.y };
    });
    // come lo legge il telefono: righe dal BASSO (readPixels) → immagine capovolta
    const letti1 = G.specchiaY(angoliVeri(posa1), h), letti2 = G.specchiaY(angoliVeri(posa2), h);
    const p1 = G.puntoDaAngoli(letti1, w, h, true, Pc, posa1, 0.15);
    ok(p1 && G.lunghezza(G.diff(p1.pos, centro)) < 0.05, `il punto 3D del cartello cade sul QR (entro 5 cm): ${p1 && p1.pos.map((v) => v.toFixed(3))}`);
    const pSbagliato = G.puntoDaAngoli(letti1, w, h, false, Pc, posa1, 0.15);
    ok(pSbagliato && G.lunghezza(G.diff(pSbagliato.pos, centro)) > 0.3, "lo stesso punto con la y NON capovolta finisce lontano (è l'errore del 13/12)");
    const dritti = G.puntoDaAngoli(angoliVeri(posa1), w, h, false, Pc, posa1, 0.15);
    ok(dritti && G.lunghezza(G.diff(dritti.pos, centro)) < 0.05, "immagine dritta, letta dritta: sul QR");
    // il verso si decide dal movimento del telefono, senza indovinare
    const v1 = G.decidiVersoDalMoto([{ angoli: letti1, w, h, proiezione: Pc, posa: posa1 }, { angoli: letti2, w, h, proiezione: Pc, posa: posa2 }], 0.15);
    ok(v1.capovolta === true, `immagine capovolta riconosciuta dal moto (errori ${JSON.stringify(v1.errori)})`);
    const v2 = G.decidiVersoDalMoto([{ angoli: angoliVeri(posa1), w, h, proiezione: Pc, posa: posa1 }, { angoli: angoliVeri(posa2), w, h, proiezione: Pc, posa: posa2 }], 0.15);
    ok(v2.capovolta === false, "immagine dritta riconosciuta dal moto");
    const v3 = G.decidiVersoDalMoto([{ angoli: letti1, w, h, proiezione: Pc, posa: posa1 }, { angoli: letti1, w, h, proiezione: Pc, posa: posa1 }], 0.15);
    ok(v3.capovolta === null, "telefono fermo: il verso resta da decidere (nessun pallino)");
    // la piazzola sta PER TERRA, non all'altezza del telefono né del cartello
    const pav = G.scegliPavimento({ yCartello: p1.pos[1], localFloor: true });
    const recM = G.creaRecinto(p1.pos, [0, 0, 1], pav.y, 4, 4);
    ok(pav.y === 0 && recM.angoli.every((a) => a[1] === 0) && Math.abs(recM.origine[2] - centro[2]) < 0.05, "la piazzola sta a y = pavimento, col piede sotto al cartello");
  }

  // 13. (seconda prova vera) pavimento col RIFLESSO del marmo e local-floor
  {
    const r1 = G.scegliPavimento({ yTelefono: 1.23, yCartello: 1.35, pianiOrizzontali: [-1.56], localFloor: true });
    ok(r1.y === 0 && r1.fonte === "local-floor" && r1.scartati.some((x) => x.y === -1.56), "piano-riflesso a −1,56 scartato, con local-floor il pavimento è y = 0");
    const r2 = G.scegliPavimento({ yTelefono: 1.23, yCartello: 1.35, pianiOrizzontali: [-1.56, 0.03], localFloor: true });
    ok(r2.y === 0.03 && r2.fonte === "piano orizzontale", "un piano vicino allo 0 affina il pavimento");
    const r3 = G.scegliPavimento({ yTelefono: 1.23, yCartello: 1.35, pianiOrizzontali: [-1.56, -0.02] });
    ok(r3.y === -0.02, "senza local-floor: il piano più VICINO sotto al cartello, mai il riflesso più basso");
    const r4 = G.scegliPavimento({ yTelefono: 1.23, yCartello: 1.35, pianiOrizzontali: [-1.56] });
    ok(r4.y === null && r4.scartati.length === 1, "solo il riflesso: nessun pavimento (e si dice perché)");
    // il pallino fuori dallo schermo o sotto la barra va sul bordo SOTTO la barra
    const sopra = G.aBordo({ x: 200, y: 40, dentro: true, davanti: true, nx: 0, ny: 0.95 }, 400, 800, 20, 110, 700);
    ok(sopra.aBordo && sopra.y >= 130, "un pallino sotto la barra in alto scende sotto la barra");
    const fuori = G.aBordo({ x: 200, y: -300, dentro: false, davanti: true, nx: 0, ny: 1.8 }, 400, 800, 20, 110, 700);
    ok(fuori.y >= 130 && fuori.y <= 680, "un pallino fuori schermo in alto va sul bordo sotto la barra");
  }
  // 14. ORIENTAMENTO DEL CARTELLO DAI 4 ANGOLI (muro bianco: ARCore non lo trova)
  {
    const w = 863, h = 1920, Pc = prospettiva((65 * Math.PI) / 180, w / h, 0.1, 100);
    const posa = G.matriceDaPosa([0.2, 1.23, 0], [Math.sin(0.06), 0, 0, Math.cos(0.06)]); // un po' in su
    const casi = [[0, 2, 0], [20, 2, 0], [40, 2, 0], [-30, 2, 0], [20, 4, 0], [0, 3, 25]];
    for (const [gradi, dist, inclina] of casi) {
      const centro = [0, 1.35, -dist];
      const a = (gradi * Math.PI) / 180, t = (inclina * Math.PI) / 180;
      const nVera = [Math.sin(a) * Math.cos(t), Math.sin(t), Math.cos(a) * Math.cos(t)];
      const r = G.normalizza(G.vettoriale([0, 1, 0], nVera)), u = G.vettoriale(nVera, r);
      const rumore = [0.4, -0.3, 0.2, -0.4, 0.3, 0.1, -0.2, 0.35];
      const angoli = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y], i) => {
        const pr = G.proiettaSuSchermo(G.somma(centro, G.somma(G.scala(r, x * 0.075), G.scala(u, y * 0.075))), G.inverti(posa), Pc, w, h);
        return { x: pr.x + rumore[2 * i], y: h - (pr.y + rumore[2 * i + 1]) }; // letto capovolto, come readPixels
      });
      const pt = G.puntoDaAngoli(angoli, w, h, true, Pc, posa, 0.15);
      const o = G.orientaCartello({ angoli, w, h, capovolta: true, proiezione: Pc, posa, latoM: 0.15, centro: pt.pos });
      const errGradi = (Math.acos(Math.min(1, G.punto(o.n, nVera))) * 180) / Math.PI;
      if (inclina) ok(o.storto, `cartello inclinato ${inclina}°: «storto», niente piazzola`);
      else ok(errGradi < 3 && !o.storto && (!o.ambiguo || dist > 3), `cartello girato ${gradi}° a ${dist} m: normale entro 3° (${errGradi.toFixed(1)}°)${o.ambiguo ? ", ambiguo" : ""}`);
    }
  }

  // 15. MODO PEZZO: fotocamera normale, cartello + pezzo nello stesso fotogramma
  {
    const w = 2160, h = 3840, f = 3000, cx = w / 2, cy = h / 2;
    const cam = [0.2, 1.2, -1.5], beccheggio = (-10 * Math.PI) / 180, imb = (-5 * Math.PI) / 180;
    const fwd = [Math.sin(imb) * -Math.cos(beccheggio) * -1 * -1, Math.sin(beccheggio), -Math.cos(imb) * Math.cos(beccheggio)];
    fwd[0] = -Math.sin(imb) * Math.cos(beccheggio);
    const right = G.normalizza(G.vettoriale(fwd, [0, 1, 0])), up = G.vettoriale(right, fwd);
    const px = (p) => { const d = G.diff(p, cam); const X = G.punto(d, right), Y = G.punto(d, up), Z = G.punto(d, fwd); return { x: cx + (f * X) / Z, y: cy - (f * Y) / Z }; };
    const quadrato = (c, n, lato) => { const r = G.normalizza(G.vettoriale([0, 1, 0], n)), u = G.vettoriale(n, r); return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => px(G.somma(c, G.somma(G.scala(r, (a * lato) / 2), G.scala(u, (b * lato) / 2))))); };
    const mappa = { versione: 1, segnaposti: { 53: { pos: [0, 1.35, -3], n: [0, 0, 1], altezza: 1.35 }, 54: { pos: [8, 1.35, -3], n: [0, 0, 1], altezza: 1.35 } } };
    const pc = G.posaQuadrato(quadrato([0, 1.35, -3], [0, 0, 1], 0.15), f, cx, cy, 0.15);
    ok(pc && Math.abs(G.lunghezza(pc.C) - G.lunghezza(G.diff([0, 1.35, -3], cam))) < 0.03 && pc.u[1] > 0.9, "posa del cartello nella fotocamera normale (distanza e «su»)");
    // con la gravità e 1 px di rumore sugli angoli (come il lettore vero): la posa resta buona
    const suCam = [G.punto([0, 1, 0], right), G.punto([0, 1, 0], up), G.punto([0, 1, 0], fwd)];
    ok(G.lunghezza(G.diff(G.suDaOrientamento(80, 0), [0, Math.cos(0.1745), -Math.sin(0.1745)])) < 0.01, "il «su» dal DeviceOrientation (β = 80°: telefono chinato di 10°)");
    const rumore1 = [[1, -1], [-1, 1], [1, 1], [-1, -1]];
    const angCart = quadrato([0, 1.35, -3], [0, 0, 1], 0.15).map((a2, i) => ({ x: a2.x + rumore1[i][0], y: a2.y + rumore1[i][1] }));
    const pcOm = G.posaQuadrato(angCart, f, cx, cy, 0.15);
    const pcG = G.posaCartelloConGravita(angCart, f, cx, cy, 0.15, G.puntoCamera(angCart, f, cx, cy, 0.15), suCam);
    const nVeraCam = [G.punto([0, 0, 1], right), G.punto([0, 0, 1], up), G.punto([0, 0, 1], fwd)];
    const gr = (a2, b2) => (Math.acos(Math.min(1, G.punto(G.normalizza(a2), G.normalizza(b2)))) * 180) / Math.PI;
    ok(gr(pcG.n, nVeraCam) <= pcG.incertezzaGradi + 1, `con la gravità, 1 px di rumore: la normale sbaglia ${gr(pcG.n, nVeraCam).toFixed(1)}° e la pagina DICHIARA ±${pcG.incertezzaGradi}° (senza gravità ${gr(pcOm.n, nVeraCam).toFixed(1)}°)`);
    const M = G.daCameraAMappa(pcG, mappa.segnaposti[53]);
    const recinti = {};
    for (const [k, v] of Object.entries(mappa.segnaposti)) recinti[k] = G.creaRecinto(v.pos, v.n, v.pos[1] - v.altezza, 0.6, 2);
    const prova = (vero, seg) => {
      const versoCam = G.normalizza(G.diff(cam, vero));
      const Xc = G.puntoCamera(quadrato(vero, versoCam, 0.03048), f, cx, cy, 0.03048);
      const pm = M(Xc);
      const dZ = G.lunghezza(Xc) - G.lunghezza(pc.C), sp = G.lunghezza(G.diff(pm, mappa.segnaposti[53].pos));
      const extra = G.erroreModoPezzo(dZ, sp, true, G.lunghezza(Xc), Xc[2] / G.lunghezza(Xc), pcG.incertezzaGradi);
      return { errore: G.lunghezza(G.diff(pm, vero)), extra, stato: G.statoPezzo(seg, pm, recinti, { fascia: 0.05, fasciaExtra: extra }).stato, pm };
    };
    const dentro = prova([0.05, 0.8, -2.5], 53), altro = prova([0.15, 1.0, -2.5], 54), bordo = prova([0.3, 0.8, -2.5], 53), fuori = prova([0.6, 1.0, -2.5], 53);
    ok(dentro.errore < 0.05 + dentro.extra, `pezzo ricostruito nella mappa: errore ${(dentro.errore * 100).toFixed(1)} cm, dentro l'errore dichiarato ${(dentro.extra * 100).toFixed(1)} cm`);
    ok(dentro.stato === "verde" && altro.stato === "rosso" && bordo.stato === "giallo" && fuori.stato === "rosso",
      `modo Pezzo: dentro ${dentro.stato}, del 54 ${altro.stato}, sul bordo ${bordo.stato} (${bordo.pm.map((v) => v.toFixed(3))}, err ${bordo.errore.toFixed(3)}), fuori ${fuori.stato}`);
    ok(G.erroreModoPezzo(1.4, 0.1, true) < 0.06 && G.erroreModoPezzo(1.4, 0.1, false) > 0.2, "senza focale misurata l'errore è grande (giallo)");
  }
  // 16. LA MAPPA: salva → riapri → inquadra UN cartello → tutte le piazzole
  {
    const viste = [{ numero: 53, pos: [0.3, 1.3, -2], n: [0, 0, 1], yPav: 0 }, { numero: 54, pos: [5.3, 1.25, -2.5], n: [-0.6, 0, 0.8], yPav: 0 }];
    const salvata = JSON.parse(JSON.stringify(G.creaMappa(viste, "2026-12-13")));
    // nuova sessione: mondo girato di 40° e spostato; si vede solo il 53
    const g = (40 * Math.PI) / 180, c = Math.cos(g), s2 = Math.sin(g), sp = [1, 0.1, 2];
    const nuovo = (v) => [c * v[0] + s2 * v[2], v[1], -s2 * v[0] + c * v[2]];
    const in53 = G.somma(nuovo(viste[0].pos), sp);
    const rimessa = G.mappaInMondo(salvata, 53, in53, nuovo(viste[0].n));
    const atteso54 = G.somma(nuovo(viste[1].pos), sp);
    ok(rimessa && G.lunghezza(G.diff(rimessa[54].pos, atteso54)) < 0.01, "dalla mappa: inquadrato il 53, il 54 torna al suo posto");
    ok(rimessa && Math.abs(rimessa[54].yPav - 0.1) < 0.01 && G.lunghezza(G.diff(rimessa[54].n, G.normalizza(nuovo(viste[1].n)))) < 0.01, "…col suo pavimento e la sua direzione");
    ok(G.mappaInMondo(salvata, 99, in53, [0, 0, 1]) === null, "un cartello che non è nella mappa non rimette niente");
  }

  // 11. i dati finti
  ok(D.CODICI.length === 68, "68 codici finti come le etichette del banco");
  ok(D.leggiQr("https://filo.gravaix.com/#/s/i/00_0000%2FFINTO0001_A%2310?g=1").codice === "FINTO0001", "il codice dentro l'indirizzo");
  ok(D.leggiQr("HTTPS://FILO.GRAVAIX.COM/I/FNT0301-H").pezzo.segnaposto === 53, "FNT0301 va al 53");
  ok(D.leggiQr("SEGNAPOSTO-54-FINTO").numero === 54, "il cartello del 54");
  ok(D.leggiQr("https://filo.gravaix.com/#/s/i/26_1268%2F11132155%2310?g=1").tipo === "ignora", "un codice VERO si ignora");
  ok(D.leggiQr("https://filo.gravaix.com/#/s/z/M-053").tipo === "ignora", "un segnaposto VERO si ignora");
  ok(D.leggiQr("RECINTO-FINTO-A").tipo === "ignora", "i marcatori del recinto si ignorano");
  ok(D.leggiQr("https://filo.gravaix.com/#/s/i/00_0000%2FFINTO0101_A%2310?gr=FAKE01-1").serie === true, "gr= senza n=: serie");
  ok(D.leggiQr("https://filo.gravaix.com/#/s/i/00_0000%2FFINTO0101_A%2310?gr=FAKE01-1&n=1").serie === false, "gr= con n=: pezzo singolo");
  ok(D.PEZZI.FINTO0401.latoMm === 43.86 && D.PEZZI.FINTO0101.latoMm === 33.19, "il lato vero dei QR finti (100×70 e 62 gr=)");
  const quanti = (n) => Object.values(D.PEZZI).filter((x) => x.segnaposto === n).length;
  ok(quanti(53) === 34 && quanti(54) === 34, "metà al 53, metà al 54");
  return errori;
}

test("il codice vero passa tutti i controlli", () => {
  assert.deepStrictEqual(controlli(G0, D0), []);
});

// ── GUASTI FINTI: ognuno deve far diventare rosse le prove ──────────────────
const GUASTI = {
  "pixel senza capovolgere la y": { pixelANdc: (px, py, w, h) => [(2 * px) / w - 1, (2 * py) / h - 1] },
  "normale non girata verso chi guarda": {
    normaleCartello: (nh, c, o) => (nh && Math.hypot(nh[0], nh[2]) > 0.9 ? { n: G0.normalizza([nh[0], 0, nh[2]]), fonte: "piano" } : { n: null, fonte: "nessun-muro" }),
  },
  "piazzola inventata su un pilastro (critico 6)": {
    normaleCartello: (nh, c, o) => { const r = G0.normaleCartello(nh, c, o); return r.n ? r : { n: G0.normalizza([o[0] - c[0], 0, o[2] - c[2]]), fonte: "osservatore" }; },
  },
  "fascia di confine dimenticata": { posizioneNelRecinto: (rec, p) => G0.posizioneNelRecinto(rec, p, 0) },
  "recinto dietro al cartello": { creaRecinto: (c, n, y, L, P) => G0.creaRecinto(c, G0.scala(n, -1), y, L, P) },
  "stato sempre cobalto": { statoPezzo: () => ({ stato: "cobalto", segno: "" }) },
  "piazzole sovrapposte danno verde (critico 1)": { statoPezzo: (s, p, r, o) => { const mio = r[String(s)]; return mio && G0.posizioneNelRecinto(mio, p, (o && o.fascia) || 0.3).esito === "dentro" && !(o && (o.tracciato === false || o.profonditaIncerta || o.doppio)) ? { stato: "verde", segno: "✓" } : G0.statoPezzo(s, p, r, o); } },
  "fascia di base 15 cm (critico 2)": { statoPezzo: (s, p, r, o) => G0.statoPezzo(s, p, r, Object.assign({ fascia: 0.15 }, o)) },
  "stima d'errore senza orientamento (critico 2)": { stimaErrore: (o) => ({ ...G0.stimaErrore(o), orientamento: 0, totale: 0.09 }) },
  "hit-test creduto sempre (critico 3)": { confrontaProfondita: () => ({ incerta: false, controllo: "d'accordo", differenza: 0 }) },
  "profondità incerta ignorata (critico 3)": { statoPezzo: (s, p, r, o) => G0.statoPezzo(s, p, r, Object.assign({}, o, { profonditaIncerta: false })) },
  "verde col tracciamento perso (critico 4)": { statoPezzo: (s, p, r, o) => G0.statoPezzo(s, p, r, Object.assign({}, o, { tracciato: true })) },
  "stesso testo unito a qualunque distanza (critico 5)": { unisciLettura: (e, n, s) => G0.unisciLettura(e, n, 1e9) },
  "serie colorata col primo pallino (critico 5)": { coloreSerie: (st) => st[0] },
  "serie colorata con la maggioranza (N65)": { coloreSerie: (st) => { const c = {}; let m = st[0]; for (const x of st) { c[x] = (c[x] || 0) + 1; if (c[x] > c[m]) m = x; } return m; } },
  "vicini non controllati ignorati (N64)": { statoPezzo: (s, p, r, o) => G0.statoPezzo(s, p, r, Object.assign({}, o, { viciniMancanti: [] })) },
  "vicino senza piazzola creduto lontano (N64)": { viciniMancanti: (n, rec, letti, u, lim) => u.filter((k) => String(k) !== String(n) && !letti[String(k)]).map(String) },
  "hit-test muto creduto (N66)": { confrontaProfondita: (a, b, s) => (b == null ? { incerta: false, controllo: "assente" } : G0.confrontaProfondita(a, b, s)) },
  "lato in decimi senza i punti della stampante (giro 12)": { latiQr62: (m) => { const l = G0.latiQr62(m); return { ...l, pieno: l.decimi.pieno / 10, ridotto: l.decimi.ridotto / 10, minimo: l.decimi.minimo / 10 }; } },
  "verde dichiarato preso per pieno (N73)": { tipoVerde: (r, m) => (r === "no" || !m.length ? "pieno" : null) },
  "lato incerto senza caso peggiore (W)": { erroreLato: (d) => d * 0.06 },
  "jsQR muto preso per buono (X)": { versioneDaJsqr: (r) => ({ versione: r ? r.version : 7, punteggio: 1 }) },
  "ritaglio senza margine (X)": { ritaglioQr: (a, w, h) => { const xs = a.map((p) => p.x), ys = a.map((p) => p.y); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; } },
  "domanda sui vicini saltata (N69)": { viciniDaControllare: () => [] },
  "NON SO preso per NO (N69)": { viciniDaControllare: (r, m) => (r === "nonso" ? [] : G0.viciniDaControllare(r, m)) },
  "serie senza il conto delle viste (N70)": { testoSerie: (v) => `${v} viste` },
  "versione vista male presa per buona (N72)": { controllaVersione: (a, v) => ({ ok: !!v && (v.versione === a || v.punteggio < 0.9), motivo: "" }) },
  "omografia affine (ignora la prospettiva)": { omografiaQuadrato: (A) => (u, v) => ({ x: A[0].x + u * (A[1].x - A[0].x) + v * (A[3].x - A[0].x), y: A[0].y + u * (A[1].y - A[0].y) + v * (A[3].y - A[0].y) }) },
  "lato ignoto preso per buono (giro 12)": { statoPezzo: (s, p, r, o) => G0.statoPezzo(s, p, r, Object.assign({}, o, { latoIgnoto: false, fasciaExtra: 0 })) },
  "doppioni non tolti": { togliDoppioni: (l) => l },
  "lato del QR di sbieco preso dal lato corto": { latoApparentePx: (a) => Math.min(...[0, 1, 2, 3].map((i) => Math.hypot(a[(i + 1) % 4].x - a[i].x, a[(i + 1) % 4].y - a[i].y))) },
  "pavimento sempre stimato": { scegliPavimento: (o) => ({ y: o.yCartello - 1.4, fonte: "stima" }) },
  "piano-riflesso preso per pavimento (seconda prova)": { scegliPavimento: (o) => (o.pianiOrizzontali && o.pianiOrizzontali.length ? { y: Math.min(...o.pianiOrizzontali), fonte: "piano orizzontale", scartati: [] } : G0.scegliPavimento(o)) },
  "pallino sopra la barra (seconda prova)": { aBordo: (pr, W, H, m) => G0.aBordo(pr, W, H, m) },
  "orientamento dal solo «di fronte» (seconda prova)": { orientaCartello: (o) => { const c = G0.trasformaPunto(o.posa, [0, 0, 0]); return { n: G0.normalizza([c[0] - o.centro[0], 0, c[2] - o.centro[2]]), psi: 0, phi: 0, storto: false, ambiguo: false }; } },
  "modo Pezzo: cartello dalla sola omografia (senza gravità)": { posaCartelloConGravita: (a, f, cx, cy, l) => G0.posaQuadrato(a, f, cx, cy, l) },
  "modo Pezzo: y della fotocamera non girata": { puntoCamera: (a, f, cx, cy, l) => { const p = G0.puntoCamera(a, f, cx, cy, l); return p && [p[0], -p[1], p[2]]; } },
  "modo Pezzo: normale del cartello al contrario": { daCameraAMappa: (pc, v) => G0.daCameraAMappa({ ...pc, n: G0.scala(pc.n, -1) }, v) },
  "modo Pezzo: focale presa per buona senza misura": { erroreModoPezzo: (dZ, sp) => G0.erroreModoPezzo(dZ, sp, true) },
  "mappa senza il giro (1 cartello)": { mappaInMondo: (m, k, pos) => { const r = m.segnaposti[String(k)]; if (!r) return null; const o = {}; for (const [kk, v] of Object.entries(m.segnaposti)) { const p = G0.somma(pos, G0.diff(v.pos, r.pos)); o[kk] = { pos: p, n: v.n, yPav: p[1] - v.altezza }; } return o; } },
  "y non capovolta (13/12)": { puntoDaAngoli: (a, w, h, cap, P, posa, l) => G0.puntoDaAngoli(a, w, h, false, P, posa, l) },
  "piazzola all'altezza del telefono (13/12)": { creaRecinto: (c, n, y, L, P) => G0.creaRecinto(c, n, 1.45, L, P) },
  "verso deciso a caso (13/12)": { decidiVersoDalMoto: () => ({ capovolta: false, moto: 1, errori: null }) },
  "verso deciso senza moto (13/12)": { decidiVersoDalMoto: (o, l) => { const r = G0.decidiVersoDalMoto(o, l, 0); return r.capovolta === null ? { ...r, capovolta: false } : r; } },
  "punto dietro disegnato davanti": { aBordo: (pr) => ({ x: pr.x, y: pr.y, aBordo: false }) },
};
for (const [nome, rotto] of Object.entries(GUASTI)) {
  test(`GUASTO FINTO «${nome}»: le prove diventano rosse`, () => {
    const G = { ...G0, ...rotto };
    const errori = controlli(G, D0);
    assert.ok(errori.length > 0, `il guasto «${nome}» non è stato visto`);
  });
}
test("GUASTO FINTO «codice vero preso per finto»: le prove diventano rosse", () => {
  const D = { ...D0, leggiQr: (t) => (/filo/i.test(t) ? { tipo: "pezzo", codice: "X", pezzo: null } : D0.leggiQr(t)) };
  let rosso;
  try { rosso = controlli(G0, D).length > 0; } catch { rosso = true; } // anche un'eccezione è "rosso"
  assert.ok(rosso);
});

test("i QR finti con correzione H hanno i moduli giusti (rifatti con qrcode, come iBOM)", (t) => {
  let QRCode;
  try { QRCode = require(process.env.QRCODE_PATH || "qrcode"); } catch { return t.skip("qrcode non installato: QRCODE_PATH=…/node_modules/qrcode"); }
  const m = (testo) => QRCode.create(testo, { errorCorrectionLevel: "H" }).modules.size;
  const g = m("https://filo.gravaix.com/#/s/i/00_0000%2FFINTO0001_A%2310?g=1");
  const gr = m("https://filo.gravaix.com/#/s/i/00_0000%2FFINTO0101_A%2310?gr=FAKE01-1&n=1");
  assert.strictEqual(g, 45);
  assert.strictEqual(gr, 49);
  assert.ok(Math.abs(G0.latiQr62(g).pieno - D0.PEZZI.FINTO0001.latoMm) < 0.01);
  assert.ok(Math.abs(G0.latiQr62(gr).pieno - D0.PEZZI.FINTO0101.latoMm) < 0.01);
});

test("(N72) la versione si ricava dall'immagine di un QR finto (prospettiva)", (t) => {
  let QRCode;
  try { QRCode = require(process.env.QRCODE_PATH || "qrcode"); } catch { return t.skip("qrcode non installato"); }
  for (const [testo, attesa] of [["https://filo.gravaix.com/#/s/i/00_0000%2FFINTO0001_A%2310?g=1", 7], ["https://filo.gravaix.com/#/s/i/00_0000%2FFINTO0101_A%2310?gr=FAKE01-1&n=1", 8], ["SEGNAPOSTO-53-FINTO", 1]]) {
    const q = QRCode.create(testo, { errorCorrectionLevel: attesa === 1 ? "M" : "H" });
    const N = q.modules.size;
    // un QR in prospettiva: angoli storti, 5-6 px per quadratino
    const angoli = [{ x: 40, y: 30 }, { x: 40 + 5.6 * N, y: 45 }, { x: 30 + 5.4 * N, y: 30 + 5.8 * N }, { x: 50, y: 40 + 5.2 * N }];
    const inv = G0.omografiaQuadrato(angoli);
    // luce(x,y): si cerca il quadratino che cade in (x,y) invertendo per campionamento fitto
    const mappa = new Map();
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (let a = 0.1; a < 1; a += 0.2) for (let b = 0.1; b < 1; b += 0.2) {
      const p = inv((c + a) / N, (r + b) / N);
      mappa.set(Math.round(p.x) + "," + Math.round(p.y), q.modules.data[r * N + c] ? 20 : 235);
    }
    const luce = (x, y) => mappa.get(Math.round(x) + "," + Math.round(y)) ?? 235;
    const vista = G0.versioneDaImmagine(angoli, luce);
    assert.strictEqual(vista.versione, attesa, `${testo}: vista ${vista.versione}`);
    assert.ok(G0.controllaVersione(attesa, vista).ok);
    // GUASTO FINTO: un QR di un'altra versione al suo posto → non torna
    assert.ok(!G0.controllaVersione(attesa + 1, vista).ok);
  }
  assert.ok(D0.PEZZI.FINTO0001.versione === 7 && D0.VERSIONE_CARTELLO === 1);
});

test("(X) jsQR legge la versione dal ritaglio di un QR finto", (t) => {
  let QRCode, jsQR;
  try { QRCode = require(process.env.QRCODE_PATH || "qrcode"); jsQR = require(process.env.JSQR_PATH || "jsqr"); } catch { return t.skip("qrcode/jsqr non installati"); }
  const q = QRCode.create("https://filo.gravaix.com/#/s/i/00_0000%2FFINTO0001_A%2310?g=1", { errorCorrectionLevel: "H" });
  const N = q.modules.size, px = 4, W = 400, H = 300, ox = 60, oy = 40;
  const img = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (q.modules.data[r * N + c])
    for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const i = ((oy + r * px + y) * W + ox + c * px + x) * 4; img[i] = img[i + 1] = img[i + 2] = 0; }
  const L = N * px;
  const rt = G0.ritaglioQr([{ x: ox, y: oy }, { x: ox + L, y: oy }, { x: ox + L, y: oy + L }, { x: ox, y: oy + L }], W, H);
  const pezzo = new Uint8ClampedArray(rt.w * rt.h * 4);
  for (let y = 0; y < rt.h; y++) pezzo.set(img.subarray(((rt.y + y) * W + rt.x) * 4, ((rt.y + y) * W + rt.x + rt.w) * 4), y * rt.w * 4);
  const v = G0.versioneDaJsqr(jsQR(pezzo, rt.w, rt.h, { inversionAttempts: "dontInvert" }));
  assert.strictEqual(v.versione, 7);
  assert.ok(G0.controllaVersione(D0.PEZZI.FINTO0001.versione, v).ok);
});

test("nessuna rete e nessuna ancora persistente/cloud nel codice della sessione (critico 7)", () => {
  const fs = require("fs"), path = require("path");
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  for (const vietato of ["requestPersistentHandle", "restorePersistentAnchor", "persistentAnchors", "cloudAnchor", "XMLHttpRequest", "WebSocket", "sendBeacon", "EventSource"])
    assert.ok(!app.includes(vietato), `app.js non deve usare ${vietato}`);
  // l'unica fetch ammessa è nessuna: la riserva zxing si carica con <script> PRIMA della sessione
  assert.ok(!/\bfetch\s*\(/.test(app), "app.js non deve fare fetch()");
});
