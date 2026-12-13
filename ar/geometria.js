/*
 * Visione AR (prototipo, dati FINTI) — le FUNZIONI PURE.
 *
 * Niente DOM, niente WebXR: solo numeri. Così si provano con `node --test`
 * (ar/prove/geometria.test.js) e lo stesso file gira nel telefono.
 *
 * Convenzioni (quelle di WebXR):
 *  - metri; asse Y in su; matrici 4×4 in colonna (Float32Array(16) come XRRigidTransform.matrix);
 *  - NDC: x da -1 (sinistra) a +1 (destra), y da -1 (basso) a +1 (alto);
 *  - pixel dell'immagine: (0,0) in alto a sinistra, y in giù.
 */
(function (radice, fabbrica) {
  const G = fabbrica();
  if (typeof module === "object" && module.exports) module.exports = G;
  else radice.Geo = G;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ── vettori ──────────────────────────────────────────────────────────────
  const somma = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const diff = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scala = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const punto = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vettoriale = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const lunghezza = (a) => Math.hypot(a[0], a[1], a[2]);
  function normalizza(a) {
    const l = lunghezza(a);
    if (!(l > 1e-9)) return null;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  // ── matrici 4×4 in colonna ───────────────────────────────────────────────
  function moltiplica(a, b) {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    return o;
  }
  /** Inversa generale (Cramer). Restituisce null se la matrice non si inverte. */
  function inverti(m) {
    const inv = new Array(16);
    inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
    inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
    inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
    inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
    inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
    inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
    inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
    inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
    inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
    inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
    inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
    inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
    inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
    inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
    inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
    inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
    let det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
    if (Math.abs(det) < 1e-12) return null;
    det = 1 / det;
    return inv.map((v) => v * det);
  }
  function trasformaPunto4(m, p) {
    const x = p[0], y = p[1], z = p[2], w = p.length > 3 ? p[3] : 1;
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12] * w,
      m[1] * x + m[5] * y + m[9] * z + m[13] * w,
      m[2] * x + m[6] * y + m[10] * z + m[14] * w,
      m[3] * x + m[7] * y + m[11] * z + m[15] * w,
    ];
  }
  function trasformaPunto(m, p) {
    const q = trasformaPunto4(m, [p[0], p[1], p[2], 1]);
    return [q[0] / q[3], q[1] / q[3], q[2] / q[3]];
  }
  const trasformaDirezione = (m, d) => [
    m[0] * d[0] + m[4] * d[1] + m[8] * d[2],
    m[1] * d[0] + m[5] * d[1] + m[9] * d[2],
    m[2] * d[0] + m[6] * d[1] + m[10] * d[2],
  ];
  /** Matrice da posizione + quaternione (x,y,z,w), come XRRigidTransform. */
  function matriceDaPosa(p, q) {
    const [x, y, z, w] = q;
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    return [
      1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy), 0,
      2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx), 0,
      2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy), 0,
      p[0], p[1], p[2], 1,
    ];
  }
  /** L'asse Y di un quaternione: per WebXR è la NORMALE della superficie colpita dall'hit-test. */
  const asseY = (q) => trasformaDirezione(matriceDaPosa([0, 0, 0], q), [0, 1, 0]);

  // ── fotocamera: pixel → raggio, punto → schermo ──────────────────────────
  /** Pixel dell'immagine (y in giù) → NDC (y in su). */
  const pixelANdc = (px, py, w, h) => [(2 * px) / w - 1, 1 - (2 * py) / h];

  /**
   * Il raggio che parte dalla fotocamera e passa per un punto NDC.
   * `proiezione` = XRView.projectionMatrix; `posaVista` = XRView.transform.matrix (vista → mondo).
   * L'immagine della fotocamera è allineata alla vista (Raw Camera Access §4.1).
   */
  function raggioDaNdc(ndc, proiezione, posaVista) {
    const invP = inverti(proiezione);
    if (!invP) return null;
    const vicino = trasformaPunto(invP, [ndc[0], ndc[1], -1]);
    const lontano = trasformaPunto(invP, [ndc[0], ndc[1], 1]);
    const dirVista = normalizza(diff(lontano, vicino));
    if (!dirVista) return null;
    const origine = trasformaPunto(posaVista, [0, 0, 0]);
    const direzione = normalizza(trasformaDirezione(posaVista, dirVista));
    return { origine, direzione };
  }

  /**
   * Punto del mondo → pixel CSS dello schermo. `vista` = XRView.transform.inverse.matrix.
   * `davanti` false = il punto è dietro alla fotocamera (non si disegna lì).
   */
  function proiettaSuSchermo(p, vista, proiezione, larghezza, altezza) {
    const c = trasformaPunto4(proiezione, trasformaPunto4(vista, [p[0], p[1], p[2], 1]));
    const davanti = c[3] > 1e-6;
    const w = davanti ? c[3] : Math.max(Math.abs(c[3]), 1e-6);
    const nx = c[0] / w, ny = c[1] / w;
    const x = ((nx + 1) / 2) * larghezza;
    const y = ((1 - ny) / 2) * altezza;
    const dentro = davanti && nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1;
    return { x, y, davanti, dentro, nx, ny };
  }

  /**
   * Dove disegnare un pallino FUORI dallo schermo o DIETRO: sul bordo, nella direzione giusta.
   * (Dietro: la proiezione si capovolge, quindi si inverte il verso.)
   */
  function aBordo(pr, larghezza, altezza, margine, alto, basso) {
    const m = margine || 0;
    const y0 = Math.max(m, alto == null ? 0 : alto + m), y1 = Math.min(altezza - m, basso == null ? altezza : basso - m);
    if (pr.dentro && pr.y >= y0 && pr.y <= y1 && pr.x >= m && pr.x <= larghezza - m) return { x: pr.x, y: pr.y, aBordo: false };
    if (pr.dentro) return { x: Math.min(larghezza - m, Math.max(m, pr.x)), y: Math.min(y1, Math.max(y0, pr.y)), aBordo: true };
    let dx = pr.nx, dy = pr.ny;
    if (!pr.davanti) { dx = -dx; dy = -dy; }
    if (!isFinite(dx) || !isFinite(dy) || (dx === 0 && dy === 0)) { dx = 0; dy = -1; }
    const k = 1 / Math.max(Math.abs(dx), Math.abs(dy));
    const nx = dx * k, ny = dy * k;
    return {
      x: Math.min(larghezza - m, Math.max(m, ((nx + 1) / 2) * larghezza)),
      y: Math.min(y1, Math.max(y0, ((1 - ny) / 2) * altezza)),
      aBordo: true,
    };
  }

  // ── il QR nell'immagine ──────────────────────────────────────────────────
  /** Centro dei 4 angoli (BarcodeDetector.cornerPoints o jsQR). */
  function centroQr(angoli) {
    let x = 0, y = 0;
    for (const a of angoli) { x += a.x; y += a.y; }
    return { x: x / angoli.length, y: y / angoli.length };
  }
  /** Lato medio in pixel. */
  function latoQrPx(angoli) {
    let s = 0;
    for (let i = 0; i < angoli.length; i++) {
      const a = angoli[i], b = angoli[(i + 1) % angoli.length];
      s += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return s / angoli.length;
  }
  /**
   * Area con segno (y in giù): POSITIVA se gli angoli girano in senso orario sullo schermo,
   * come li dà il lettore su un'immagine dritta. Negativa = immagine a specchio.
   */
  function areaFirmata(angoli) {
    let s = 0;
    for (let i = 0; i < angoli.length; i++) {
      const a = angoli[i], b = angoli[(i + 1) % angoli.length];
      s += a.x * b.y - b.x * a.y;
    }
    return s / 2;
  }
  /**
   * Distanza lungo il RAGGIO stimata dalla grandezza del QR (riserva quando l'hit-test non trova niente).
   * fPx = lunghezza focale in pixel; cosAsse = coseno fra raggio e asse ottico.
   */
  function distanzaDaLato(latoPx, latoM, fPx, cosAsse) {
    if (!(latoPx > 0) || !(latoM > 0) || !(fPx > 0)) return null;
    const z = (fPx * latoM) / latoPx;
    const c = cosAsse > 0.05 ? cosAsse : 1;
    return z / c;
  }

  /**
   * Il lato "vero" in pixel del QR visto di sbieco: inclinando, una coppia di lati si accorcia
   * (lo scorcio) e l'altra no; dentro una coppia il lato vicino è più lungo del lontano.
   */
  function latoApparentePx(angoli) {
    // la media dei due lati OPPOSTI (il vicino e il lontano si compensano), la coppia più lunga
    const l = (i) => { const a = angoli[i], b = angoli[(i + 1) % 4]; return Math.hypot(b.x - a.x, b.y - a.y); };
    return Math.max((l(0) + l(2)) / 2, (l(1) + l(3)) / 2);
  }
  /** Lunghezza focale in pixel (asse y) dagli intrinseci: f = P[5]·h/2 (Raw Camera Access, K = S·P). */
  const focalePx = (proiezione, altezzaImmagine) => (proiezione[5] * altezzaImmagine) / 2;

  /**
   * Omografia dal quadrato unitario ai 4 angoli del QR (in senso orario dall'alto a sinistra):
   * (0,0) → angolo 0, (1,0) → 1, (1,1) → 2, (0,1) → 3. (Heckbert, quadrato → quadrilatero.)
   */
  function omografiaQuadrato(angoli) {
    const [p0, p1, p2, p3] = angoli;
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
    const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
    let a, b, c = p0.x, d, e, f = p0.y, g = 0, h = 0;
    const den = dx1 * dy2 - dx2 * dy1;
    if ((Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) || Math.abs(den) < 1e-12) {
      a = p1.x - p0.x; b = p3.x - p0.x; d = p1.y - p0.y; e = p3.y - p0.y;
    } else {
      g = (dx3 * dy2 - dx2 * dy3) / den;
      h = (dx1 * dy3 - dx3 * dy1) / den;
      a = p1.x - p0.x + g * p1.x; b = p3.x - p0.x + h * p3.x; d = p1.y - p0.y + g * p1.y; e = p3.y - p0.y + h * p3.y;
    }
    return (u, v) => { const w = g * u + h * v + 1; return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w }; };
  }

  /**
   * (N72) La versione del QR VISTA nell'immagine: si prova ogni versione v (lato 17 + 4·v quadratini)
   * e si guarda se la riga e la colonna di temporizzazione (riga 6 / colonna 6, chiaro-scuro alternati)
   * tornano. `luce(x, y)` = luminosità 0-255 del pixel. Restituisce la migliore e quanto torna (0-1).
   */
  function versioneDaImmagine(angoli, luce, vMax) {
    const H = omografiaQuadrato(angoli);
    let migliore = { versione: null, punteggio: 0 };
    for (let v = 1; v <= (vMax || 20); v++) {
      const N = 17 + 4 * v;
      const m = (r, c) => { const p = H((c + 0.5) / N, (r + 0.5) / N); return luce(p.x, p.y); };
      const soglia = (m(3, 3) + m(1, 1)) / 2; // centro del mirino (scuro) e il suo anello chiaro
      if (!(m(1, 1) - m(3, 3) > 20)) continue;
      let giusti = 0, tot = 0;
      for (let k = 8; k <= N - 9; k++) {
        const scuro = k % 2 === 0;
        if ((m(6, k) < soglia) === scuro) giusti++;
        if ((m(k, 6) < soglia) === scuro) giusti++;
        tot += 2;
      }
      const punteggio = giusti / tot;
      if (punteggio > migliore.punteggio + 1e-9) migliore = { versione: v, punteggio };
    }
    return migliore;
  }
  /** La versione vista torna con quella attesa (rifatta dal testo)? Sotto 0,9 di punteggio: non verificata. */
  function controllaVersione(attesa, vista) {
    if (attesa == null) return { ok: false, motivo: "versione attesa sconosciuta" };
    if (!vista || vista.versione == null || vista.punteggio < 0.9) return { ok: false, motivo: "versione del QR non verificata nell'immagine" };
    if (vista.versione !== attesa) return { ok: false, motivo: `versione del QR vista ${vista.versione}, attesa ${attesa}: non torna` };
    return { ok: true, motivo: "" };
  }

  /**
   * (N69) Si leggono i cartelli solo da vicino: un giro senza vicini letti non prova che non ci sono.
   * Risposta alla domanda «Ci sono altri segnaposti entro 4 metri?»:
   *  - "no"        → i vicini sono a posto;
   *  - "si"/"nonso" → restano da controllare finché non si leggono i loro cartelli (`mancanti`);
   *  - nessuna     → da chiedere.
   */
  function viciniDaControllare(risposta, mancanti) {
    if (risposta === "no") return [];
    if (risposta === "si" || risposta === "nonso") return mancanti;
    return mancanti.length ? mancanti : ["domanda senza risposta"];
  }
  /**
   * (N73) Che verde è: "pieno" se i cartelli vicini sono stati LETTI; "dichiarato" se è acceso solo
   * dal «NO» alla domanda (si disegna diverso: ✓ dichiarato); null se non è verde.
   */
  function tipoVerde(risposta, mancanti) {
    if (!mancanti.length && risposta != null) return "pieno";
    if (risposta === "no") return "dichiarato";
    return null;
  }
  /**
   * (W) Lato del QR non certo (etichette vecchie: 35 mm invece di ~33): da −15 % a +6 %.
   * L'errore di profondità nel caso peggiore, da aggiungere alla fascia.
   */
  function erroreLato(distanza, meno, piu) {
    const m = meno == null ? 0.15 : meno, p = piu == null ? 0.06 : piu;
    return distanza * Math.max(m, p);
  }
  /** (X) Il risultato di jsQR sul ritaglio del QR → versione vista (punteggio 1 se letto, 0 se no). */
  const versioneDaJsqr = (r) => (r && Number.isInteger(r.version) ? { versione: r.version, punteggio: 1 } : { versione: null, punteggio: 0 });
  /** (X) Il ritaglio del QR (con 15 % di margine bianco attorno) dentro l'immagine. */
  function ritaglioQr(angoli, w, h) {
    const xs = angoli.map((a) => a.x), ys = angoli.map((a) => a.y);
    const lato = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const m = Math.ceil(lato * 0.15);
    const x0 = Math.max(0, Math.floor(Math.min(...xs)) - m), y0 = Math.max(0, Math.floor(Math.min(...ys)) - m);
    const x1 = Math.min(w, Math.ceil(Math.max(...xs)) + m), y1 = Math.min(h, Math.ceil(Math.max(...ys)) + m);
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  /** (N70) Su un pallino di serie: quante parti viste su quante. */
  const testoSerie = (viste, totale) => `${viste} di ${totale == null ? "?" : totale} viste`;

  /**
   * Pixel del QR → NDC, sapendo se l'immagine letta è CAPOVOLTA in verticale
   * (readPixels dà le righe dal basso e la texture della fotocamera ha un suo verso).
   */
  function ndcDaPixel(px, py, w, h, capovolta) {
    const n = pixelANdc(px, py, w, h);
    return capovolta ? [n[0], -n[1]] : n;
  }
  /** Gli angoli letti in un'immagine capovolta, riportati nell'immagine dritta. */
  const specchiaY = (angoli, h) => angoli.map((a) => ({ x: a.x, y: h - a.y }));

  /**
   * IL PUNTO 3D DI UN QR: raggio dal centro del QR (pixel → NDC → inversa della proiezione →
   * posa della vista) e distanza dalla grandezza nota del QR (lato in metri).
   * L'immagine della fotocamera è allineata alla vista (Raw Camera Access §4.1).
   */
  function puntoDaAngoli(angoli, w, h, capovolta, proiezione, posa, latoM) {
    const c = centroQr(angoli);
    const ndc = ndcDaPixel(c.x, c.y, w, h, capovolta);
    const raggio = raggioDaNdc(ndc, proiezione, posa);
    if (!raggio) return null;
    const avanti = normalizza(trasformaDirezione(posa, [0, 0, -1]));
    const d = distanzaDaLato(latoApparentePx(angoli), latoM, focalePx(proiezione, h), punto(raggio.direzione, avanti));
    if (!d) return null;
    return { raggio, dQr: d, pos: somma(raggio.origine, scala(raggio.direzione, d)), ndc };
  }

  /**
   * L'ORIENTAMENTO DEL CARTELLO DAI SUOI 4 ANGOLI (PnP vincolato; il muro di ARCore non serve:
   * su un muro bianco liscio non lo trova). Il centro 3D viene dalla grandezza (lato noto); si cerca
   * l'orientamento (giro ψ attorno alla verticale rispetto a «di fronte a chi guarda», inclinazione φ)
   * il cui quadrato di lato `latoM`, coi lati dritti, riproiettato con gli intrinseci della vista,
   * cade sugli angoli letti. Gli angoli si confrontano senza badare all'ordine.
   * Restituisce la normale (verso chi guarda), ψ, φ, l'errore (px²), e due avvisi:
   * `storto` (|φ| > 15°: cartello non dritto) e `ambiguo` (il ψ col segno opposto spiega quasi
   * altrettanto bene: succede da lontano, dove la prospettiva è debole).
   */
  function orientaCartello(o) {
    const { w, h, proiezione, posa, latoM, centro } = o;
    const visti = o.capovolta ? specchiaY(o.angoli, h) : o.angoli; // nell'immagine dritta
    const vista = inverti(posa);
    const cam = trasformaPunto(posa, [0, 0, 0]);
    const versoCam = normalizza([cam[0] - centro[0], 0, cam[2] - centro[2]]) || [0, 0, 1];
    const lato = vettoriale([0, 1, 0], versoCam); // orizzontale, nel piano del muro di fronte
    const normaleDa = (psi, phi) => {
      const c = Math.cos(psi), s = Math.sin(psi);
      const hz = normalizza(somma(scala(versoCam, c), scala(lato, s)));
      return [hz[0] * Math.cos(phi), Math.sin(phi), hz[2] * Math.cos(phi)];
    };
    const errore = (psi, phi) => {
      const n = normaleDa(psi, phi);
      const r = normalizza(vettoriale([0, 1, 0], n));
      const u = vettoriale(n, r);
      let e = 0;
      for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
        const p = somma(centro, somma(scala(r, (a * latoM) / 2), scala(u, (b * latoM) / 2)));
        const pr = proiettaSuSchermo(p, vista, proiezione, w, h);
        let m = Infinity;
        for (const v of visti) m = Math.min(m, (v.x - pr.x) ** 2 + (v.y - pr.y) ** 2);
        e += m;
      }
      return e;
    };
    const G = Math.PI / 180;
    const cerca = (psiDa, psiA, passo, phiDa, phiA) => {
      let best = { e: Infinity, psi: 0, phi: 0 };
      for (let psi = psiDa; psi <= psiA + 1e-9; psi += passo)
        for (let phi = phiDa; phi <= phiA + 1e-9; phi += passo) {
          const e = errore(psi * G, phi * G);
          if (e < best.e) best = { e, psi, phi };
        }
      return best;
    };
    const affina = (b) => { let x = b; for (const p of [0.5, 0.1]) x = cerca(x.psi - 4 * p, x.psi + 4 * p, p, x.phi - 4 * p, x.phi + 4 * p); return x; };
    const best = affina(cerca(-75, 75, 1.5, -30, 30));
    const opposto = best.psi >= 0 ? affina(cerca(-75, -3, 1.5, -30, 30)) : affina(cerca(3, 75, 1.5, -30, 30));
    const ambiguo = Math.abs(best.psi) > 8 && opposto.e < best.e * 2 + 4;
    return {
      n: normaleDa(best.psi * G, best.phi * G), psi: best.psi, phi: best.phi, errore: best.e,
      storto: Math.abs(best.phi) > 15, ambiguo, psiOpposto: opposto.psi, erroreOpposto: opposto.e,
    };
  }

  // ── MODO «PEZZO»: fotocamera NORMALE (getUserMedia), niente WebXR ──────────────────────────
  // Coordinate della fotocamera: x a destra, y in SU, z in AVANTI. Pixel: (0,0) in alto a sinistra.
  // Intrinseci: focale `f` in pixel (misurata al cambio di modo), centro ottico al centro dell'immagine.

  /** Omografia da 4 punti (DLT con h33 = 1): src [x,y] → dst [x,y]. */
  function omografia4(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    // Gauss con pivot
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++) if (r !== c) {
        const k = A[r][c] / A[c][c];
        for (let k2 = c; k2 < 8; k2++) A[r][k2] -= k * A[c][k2];
        b[r] -= k * b[c];
      }
    }
    const h = b.map((v, i) => v / A[i][i]);
    return [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
  }

  /**
   * Il centro 3D di un QR nella fotocamera normale, dalla grandezza nota. Un'etichetta fuori asse
   * (angolo θ) si vede più grande se è girata verso il telefono (1/cos²θ) che se è parallela
   * all'immagine (1/cosθ): si usa la via di mezzo (cos^1,5 θ) e l'errore che resta (≤ 1 − √cosθ)
   * entra nella fascia (erroreModoPezzo).
   */
  function puntoCamera(angoli, f, cx, cy, latoM) {
    const c = centroQr(angoli), s = latoApparentePx(angoli);
    if (!(s > 0) || !(f > 0)) return null;
    const dir = normalizza([(c.x - cx) / f, -(c.y - cy) / f, 1]);
    const d = (f * latoM) / (s * Math.pow(dir[2], 1.5));
    return scala(dir, d);
  }

  /**
   * La POSA DEL CARTELLO nella fotocamera normale dai 4 angoli (omografia → [r1 r2 t]).
   * Nessuna gravità qui: il «su» del cartello è il su del QR stampato (appeso dritto); fra i 4 modi
   * di numerare gli angoli si prende quello col «su» più vicino al su dell'immagine.
   * Restituisce C (centro), r (destra), u (su), n (normale verso la fotocamera).
   */
  function posaQuadrato(angoli, f, cx, cy, latoM) {
    const L2 = latoM / 2;
    const piano = [[-L2, L2], [L2, L2], [L2, -L2], [-L2, -L2]];
    const norm = angoli.map((a) => [(a.x - cx) / f, -(a.y - cy) / f]);
    let migliore = null;
    for (let k = 0; k < 4; k++) {
      const dst = [0, 1, 2, 3].map((i) => norm[(i + k) % 4]);
      const H = omografia4(piano, dst);
      if (!H) continue;
      const h1 = [H[0][0], H[1][0], H[2][0]], h2 = [H[0][1], H[1][1], H[2][1]], h3 = [H[0][2], H[1][2], H[2][2]];
      let lam = 2 / (lunghezza(h1) + lunghezza(h2));
      if (h3[2] * lam < 0) lam = -lam; // davanti alla fotocamera
      let r1 = scala(h1, lam), r2 = scala(h2, lam);
      const t = scala(h3, lam);
      // ortonormalizza
      r1 = normalizza(r1); r2 = normalizza(diff(r2, scala(r1, punto(r1, r2))));
      let n = vettoriale(r1, r2);
      if (punto(n, scala(t, -1)) < 0) n = scala(n, -1);
      const cand = { C: t, r: r1, u: r2, n };
      if (!migliore || r2[1] > migliore.u[1]) migliore = cand;
    }
    return migliore;
  }

  /** Il «su» del mondo nelle coordinate della fotocamera posteriore, da DeviceOrientationEvent (β, γ in gradi; telefono in verticale). */
  function suDaOrientamento(beta, gamma) {
    const b = (beta * Math.PI) / 180, g = (gamma * Math.PI) / 180;
    const d = [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)]; // nel telefono: x destra, y su, z fuori dallo schermo
    return normalizza([d[0], d[1], -d[2]]); // la fotocamera dietro guarda verso −z del telefono
  }

  /**
   * La POSA DEL CARTELLO nella fotocamera normale CON LA GRAVITÀ (il «su» del telefono): la stessa ricerca
   * vincolata dell'AR (cartello dritto su un muro: normale orizzontale, lati dritti; si cerca il giro ψ e
   * l'inclinazione φ). L'omografia libera da lontano è instabile (1 px di rumore = 30° di errore): questa no.
   */
  function posaCartelloConGravita(angoli, f, cx, cy, latoM, centro, su) {
    const up = normalizza(su);
    const togli = (v) => normalizza(diff(v, scala(up, punto(v, up))));
    const versoCam = togli(scala(centro, -1)) || [0, 0, -1];
    const lato = normalizza(vettoriale(up, versoCam));
    const normaleDa = (psi, phi) => {
      const hz = normalizza(somma(scala(versoCam, Math.cos(psi)), scala(lato, Math.sin(psi))));
      return normalizza(somma(scala(hz, Math.cos(phi)), scala(up, Math.sin(phi))));
    };
    const px = (P) => ({ x: cx + (f * P[0]) / P[2], y: cy - (f * P[1]) / P[2] });
    const errore = (psi, phi) => {
      const n = normaleDa(psi, phi);
      const r = normalizza(vettoriale(up, n)), u = normalizza(vettoriale(n, r));
      let e = 0;
      for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
        const q = px(somma(centro, somma(scala(r, (a * latoM) / 2), scala(u, (b * latoM) / 2))));
        let m = Infinity;
        for (const v of angoli) m = Math.min(m, (v.x - q.x) ** 2 + (v.y - q.y) ** 2);
        e += m;
      }
      return e;
    };
    const Gr = Math.PI / 180;
    const cerca = (a0, a1, passo, f0, f1) => {
      let best = { e: Infinity, psi: 0, phi: 0 };
      for (let a = a0; a <= a1 + 1e-9; a += passo) for (let b = f0; b <= f1 + 1e-9; b += passo) {
        const e = errore(a * Gr, b * Gr);
        if (e < best.e) best = { e, psi: a, phi: b };
      }
      return best;
    };
    const affina = (b) => { let x = b; for (const p of [0.5, 0.1]) x = cerca(x.psi - 4 * p, x.psi + 4 * p, p, x.phi - 4 * p, x.phi + 4 * p); return x; };
    const best = affina(cerca(-75, 75, 1.5, -30, 30));
    const opposto = best.psi >= 0 ? affina(cerca(-75, -3, 1.5, -30, 30)) : affina(cerca(3, 75, 1.5, -30, 30));
    // quasi di fronte, i due giri ±ψ spiegano gli angoli quasi uguale (ambiguità del quadrato visto di fronte):
    // si usa la via di mezzo e si DICHIARA la metà della differenza come incertezza
    const doppio = Math.abs(best.psi) > 3 && opposto.e < best.e * 2 + 4;
    const psiUso = doppio ? (best.psi + opposto.psi) / 2 : best.psi;
    const n = normaleDa(psiUso * Gr, best.phi * Gr);
    // quanto è incerto il giro: fin dove l'errore resta dentro il rumore degli angoli (≈1,5 px per angolo)
    const soglia = best.e + 4 * 1.5 * 1.5;
    let dSu = 0, dGiu = 0;
    while (dSu < 45 && errore((best.psi + dSu + 0.5) * Gr, best.phi * Gr) <= soglia) dSu += 0.5;
    while (dGiu < 45 && errore((best.psi - dGiu - 0.5) * Gr, best.phi * Gr) <= soglia) dGiu += 0.5;
    const incertezzaGradi = Math.max(dSu, dGiu) + (doppio ? Math.abs(best.psi - opposto.psi) / 2 : 0);
    return {
      C: centro, n, incertezzaGradi, u: normalizza(diff(up, scala(n, punto(up, n)))) || up, psi: psiUso, phi: best.phi, errore: best.e,
      storto: Math.abs(best.phi) > 15, ambiguo: incertezzaGradi > 25, psiOpposto: opposto.psi,
    };
  }

  /**
   * Dalla fotocamera alla MAPPA DEI SEGNAPOSTI, usando il cartello visto (posa in camera `pc`) e la
   * sua voce nella mappa ({ pos, n }, su = +y). Restituisce la funzione punto-camera → punto-mappa.
   */
  function daCameraAMappa(pc, voce) {
    const up = [0, 1, 0];
    const nM = normalizza([voce.n[0], 0, voce.n[2]]);
    const rM = normalizza(vettoriale(up, nM));
    // la fotocamera ha z in AVANTI (terna sinistra rispetto al mondo, che ha z verso chi guarda):
    // la «destra» del cartello qui è normale × su, nel mondo su × normale
    const rC = normalizza(vettoriale(pc.n, pc.u));
    return (X) => {
      const d = diff(X, pc.C);
      return somma(voce.pos, somma(scala(rM, punto(d, rC)), somma(scala(up, punto(d, pc.u)), scala(nM, punto(d, pc.n)))));
    };
  }

  /**
   * Errore in più (m) nel modo Pezzo, da aggiungere alla fascia: focale (3 % se misurata, 15 % se no)
   * sulla differenza di profondità pezzo-cartello, l'incertezza del giro del cartello (almeno 5°) sullo spostamento,
   * e l'etichetta fuori asse (distanza × (1 − √cosθ)).
   */
  function erroreModoPezzo(dZ, spostamento, focaleMisurata, distanza, cosAsse, incertezzaGradi) {
    const obliqua = distanza && cosAsse ? distanza * (1 - Math.sqrt(cosAsse)) : 0;
    const giro = Math.max(5, incertezzaGradi || 0);
    return Math.abs(dZ) * (focaleMisurata ? 0.03 : 0.15) + Math.abs(spostamento) * Math.sin((giro * Math.PI) / 180) + obliqua;
  }

  // ── LA MAPPA DEI SEGNAPOSTI (privata, nel telefono: niente cloud) ──────────────────────────
  /** Dalla sessione AR: per ogni cartello con piazzola, posizione, normale e altezza sul pavimento. */
  function creaMappa(cartelli, adesso) {
    const segnaposti = {};
    for (const c of cartelli) {
      if (!c.pos || !c.n || c.yPav == null) continue;
      segnaposti[String(c.numero)] = { pos: c.pos.slice(), n: normalizza([c.n[0], 0, c.n[2]]), altezza: c.pos[1] - c.yPav };
    }
    return { versione: 1, salvata: adesso || null, segnaposti };
  }
  /**
   * Basta inquadrare UN cartello: dalla sua posa di adesso (pos, n) si rimettono TUTTI i segnaposti
   * della mappa nel mondo di adesso (giro attorno alla verticale + traslazione).
   * Restituisce { numero: { pos, n, yPav } } oppure null se quel cartello non è nella mappa.
   */
  function mappaInMondo(mappa, numero, pos, n) {
    const rif = mappa && mappa.segnaposti && mappa.segnaposti[String(numero)];
    if (!rif) return null;
    const a = Math.atan2(rif.n[0], rif.n[2]), b = Math.atan2(n[0], n[2]);
    const g = b - a, c = Math.cos(g), s = Math.sin(g);
    const gira = (v) => [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
    const out = {};
    for (const [k, v] of Object.entries(mappa.segnaposti)) {
      const p = somma(pos, gira(diff(v.pos, rif.pos)));
      out[k] = { pos: p, n: gira(v.n), yPav: p[1] - v.altezza };
    }
    return out;
  }

  /**
   * IL VERSO DELL'IMMAGINE, deciso dal MOVIMENTO (deterministico, nessuna ipotesi sulla texture):
   * con due letture dello stesso QR da due pose diverse, per ogni ipotesi (dritta / capovolta) si
   * ricava il punto 3D dalla prima e lo si riproietta nella seconda. L'ipotesi giusta torna; quella
   * sbagliata sbaglia di circa 2 × lo spostamento verticale (un'immagine a specchio si muove al contrario).
   * `oss` = [{ angoli, w, h, proiezione, posa }] (angoli nell'immagine come letta). Serve un po' di
   * movimento in su/giù del telefono (`motoMin` in NDC). Restituisce true (capovolta), false (dritta) o null.
   */
  function decidiVersoDalMoto(oss, latoM, motoMin) {
    const mm = motoMin == null ? 0.08 : motoMin;
    if (!oss || oss.length < 2) return { capovolta: null, moto: 0, errori: null };
    const err = { dritta: 0, capovolta: 0 };
    let moto = 0, n = 0;
    for (let i = 1; i < oss.length; i++) {
      const a = oss[i - 1], b = oss[i];
      for (const cap of [false, true]) {
        const pa = puntoDaAngoli(a.angoli, a.w, a.h, cap, a.proiezione, a.posa, latoM);
        if (!pa) return { capovolta: null, moto, errori: null };
        const pr = proiettaSuSchermo(pa.pos, inverti(b.posa), b.proiezione, 2, 2);
        const cb = centroQr(b.angoli);
        const ob = ndcDaPixel(cb.x, cb.y, b.w, b.h, cap);
        err[cap ? "capovolta" : "dritta"] += Math.hypot(pr.nx - ob[0], pr.ny - ob[1]);
      }
      // quanto si è mosso il QR in verticale nell'immagine (non dipende dall'ipotesi)
      moto += Math.abs(centroQr(b.angoli).y - centroQr(a.angoli).y) / (b.h / 2);
      n++;
    }
    const ed = err.dritta / n, ec = err.capovolta / n;
    let capovolta = null;
    if (moto >= mm) {
      if (ed < 0.5 * ec && ec / Math.max(1, n) > 0) capovolta = false;
      else if (ec < 0.5 * ed) capovolta = true;
    }
    return { capovolta, moto, errori: { dritta: ed, capovolta: ec } };
  }

  // ── il cartello e il recinto ─────────────────────────────────────────────
  /**
   * La direzione "davanti al cartello", ORIZZONTALE e verso chi guarda.
   * Serve un PIANO VERTICALE affidabile dietro al cartello (la normale dell'hit-test,
   * entro `tolleranzaGradi` dall'orizzontale). Su un pilastro, su un palo o con un
   * cartello storto NON c'è: allora la piazzola NON si disegna (n = null) e lo si dice.
   * Mai inventare la direzione da dove sta chi guarda.
   */
  function normaleCartello(normaleHit, posCartello, posOsservatore, tolleranzaGradi) {
    const tol = tolleranzaGradi == null ? 10 : tolleranzaGradi;
    if (!normaleHit) return { n: null, fonte: "nessun-muro" };
    const l = lunghezza(normaleHit) || 1;
    const quantoOrizzontale = Math.hypot(normaleHit[0], normaleHit[2]) / l;
    const nh = normalizza([normaleHit[0], 0, normaleHit[2]]);
    if (!nh || quantoOrizzontale < Math.cos((tol * Math.PI) / 180)) return { n: null, fonte: "nessun-muro" };
    const vo = normalizza([posOsservatore[0] - posCartello[0], 0, posOsservatore[2] - posCartello[2]]);
    if (vo && punto(nh, vo) < 0) return { n: scala(nh, -1), fonte: "piano" };
    return { n: nh, fonte: "piano" };
  }

  /**
   * L'altezza del PAVIMENTO (seconda prova vera, 13/12: il marmo lucido dava un piano-RIFLESSO a −1,56 m).
   * Un candidato vale solo se sta fra 0,3 e 2,0 m sotto al TELEFONO e sotto al cartello.
   *  - con 'local-floor': il pavimento è y = 0; un hit-test in giù o un piano orizzontale lo può
   *    affinare solo se sta entro ±0,2 m da 0;
   *  - senza: l'hit-test in giù dal cartello; se no il piano orizzontale PIÙ VICINO sotto al cartello
   *    (mai uno più basso: i riflessi stanno sotto).
   * Mai una stima: senza pavimento { y: null } («Inquadra il pavimento»). `scartati` dice perché.
   */
  function scegliPavimento(o) {
    const yc = o.yCartello, yt = o.yTelefono == null ? yc : o.yTelefono;
    const scartati = [];
    const vaglia = (y, fonte) => {
      if (y == null || !isFinite(y)) return false;
      const sotto = yt - y;
      let perche = null;
      if (sotto < 0.3) perche = `solo ${sotto.toFixed(2)} m sotto al telefono`;
      else if (sotto > 2.0) perche = `${sotto.toFixed(2)} m sotto al telefono (troppo: riflesso?)`;
      else if (y > yc - 0.3) perche = "non sta sotto al cartello";
      else if (o.localFloor && Math.abs(y) > 0.2) perche = `lontano ${Math.abs(y).toFixed(2)} m dallo 0 di local-floor`;
      if (perche) { scartati.push({ y, fonte, perche }); return false; }
      return true;
    };
    const hitOk = vaglia(o.hitGiu, "hit-test in giù");
    const piani = (o.pianiOrizzontali || []).filter((y) => vaglia(y, "piano orizzontale"));
    if (hitOk) return { y: o.hitGiu, fonte: "hit-test in giù", scartati };
    if (piani.length) return { y: Math.max(...piani), fonte: "piano orizzontale", scartati };
    if (o.localFloor) return { y: 0, fonte: "local-floor", scartati };
    return { y: null, fonte: "nessuno", scartati };
  }

  /**
   * Il recinto: dal centro del cartello proiettato sul pavimento, `profondita` metri DAVANTI
   * (lungo la normale) e `larghezza` metri centrati di lato.
   */
  function creaRecinto(posCartello, normale, yPavimento, larghezza, profondita) {
    const n = normalizza([normale[0], 0, normale[2]]) || [0, 0, 1];
    const t = vettoriale([0, 1, 0], n); // a destra di chi guarda il cartello... o a sinistra: è simmetrico
    const origine = [posCartello[0], yPavimento, posCartello[2]];
    const L = larghezza, P = profondita;
    const angoli = [
      somma(origine, scala(t, -L / 2)),
      somma(origine, scala(t, L / 2)),
      somma(somma(origine, scala(t, L / 2)), scala(n, P)),
      somma(somma(origine, scala(t, -L / 2)), scala(n, P)),
    ];
    const centro = somma(origine, scala(n, P / 2));
    return { origine, n, t, L, P, angoli, centro, y: yPavimento };
  }

  /** Coordinate del punto (proiettato sul pavimento) nel recinto: a = di lato, b = in profondità. */
  function coordNelRecinto(rec, p) {
    const d = [p[0] - rec.origine[0], 0, p[2] - rec.origine[2]];
    return { a: punto(d, rec.t), b: punto(d, rec.n) };
  }

  /**
   * Dentro / confine / fuori. `distanza` = quanto è lontano dal bordo (positivo dentro).
   * Nella fascia di ± `fascia` metri dal bordo: "confine" (da confermare, mai indovinare).
   */
  function posizioneNelRecinto(rec, p, fascia) {
    const f = fascia == null ? 0.15 : fascia;
    const { a, b } = coordNelRecinto(rec, p);
    const dx = rec.L / 2 - Math.abs(a); // >0 dentro di lato
    const dz = Math.min(b, rec.P - b); // >0 dentro in profondità
    let distanza;
    if (dx >= 0 && dz >= 0) distanza = Math.min(dx, dz);
    else {
      const ex = Math.max(0, -dx), ez = Math.max(0, -dz);
      distanza = -Math.hypot(ex, ez);
    }
    let esito;
    if (Math.abs(distanza) <= f) esito = "confine";
    else esito = distanza > 0 ? "dentro" : "fuori";
    return { esito, distanza, a, b };
  }

  /**
   * La STIMA D'ERRORE che si usa come fascia di confine: la SOMMA degli errori.
   * Il più grosso è l'orientamento del cartello: `gradi` a `profondita` metri
   * (3° a 4 m ≈ 21 cm). Gli altri (cm): posizione del cartello, deriva, profondità del pezzo.
   */
  function stimaErrore(o) {
    const P = o.profondita, gradi = o.gradi == null ? 3 : o.gradi;
    const orientamento = P * Math.tan((gradi * Math.PI) / 180);
    const cartello = o.cartello == null ? 0.03 : o.cartello;
    const deriva = o.deriva == null ? 0.03 : o.deriva;
    const pezzo = o.pezzo == null ? 0.03 : o.pezzo;
    return { totale: orientamento + cartello + deriva + pezzo, orientamento, cartello, deriva, pezzo, gradi, P };
  }

  /**
   * La profondità del punto: la STIMA PRINCIPALE viene dalla grandezza nota del QR
   * (4 angoli + intrinseci della fotocamera); l'hit-test è solo un CONTROLLO
   * (su un fianco liscio colpisce il pavimento dietro). Se differiscono oltre `soglia`: incerta.
   */
  function confrontaProfondita(dQr, dHit, soglia) {
    const s = soglia == null ? 0.25 : soglia;
    // (N66) hit-test che non risponde: il controllo manca → incerta (giallo), mai verde
    if (dHit == null || !isFinite(dHit)) return { incerta: true, controllo: "assente", differenza: null };
    const differenza = Math.abs(dHit - dQr);
    return { incerta: differenza > s, controllo: differenza > s ? "diverso" : "d'accordo", differenza };
  }

  /**
   * Il lato del QR sull'etichetta 62 mm di iBOM (etichetta-62-nuova.ts:421-426 e :631-635):
   * alloggio 343 decimi di mm; decimi per modulo = floor(343 / moduli) (pieno), con due cedimenti
   * se il resto non ci sta (−1, −2, mai sotto 5); poi i decimi diventano PUNTI interi a 300 dpi.
   * 45 moduli → 315 decimi (30,48 mm stampati), 49 → 343 (33,19 mm), 49 ridotto → 294 (29,04 mm).
   */
  function latiQr62(moduli) {
    const px = Math.max(1, Math.floor(343 / moduli));
    const decimi = { pieno: px, ridotto: Math.max(1, px - 1), minimo: Math.max(Math.min(5, px), px - 2) };
    const mm = (d) => (moduli * Math.max(1, Math.round((d * 300) / 254))) / (300 / 25.4);
    return {
      moduli,
      decimi: { pieno: moduli * decimi.pieno, ridotto: moduli * decimi.ridotto, minimo: moduli * decimi.minimo },
      pieno: mm(decimi.pieno), ridotto: mm(decimi.ridotto), minimo: mm(decimi.minimo),
    };
  }
  /** Errore di profondità (m) se il QR fosse in realtà del cedimento più piccolo: il caso peggiore. */
  const erroreCedimento = (distanza, lati) => distanza * (1 - lati.minimo / lati.pieno);

  /**
   * (N64) I cartelli VICINI sono stati controllati? Per ogni altro segnaposto possibile:
   * non ancora letto → manca; letto ma senza piazzola e entro `limite` metri dalla mia → manca.
   * Letto lontano oltre `limite` (o con la sua piazzola, che entra nel conto delle sovrapposte) → a posto.
   */
  function viciniMancanti(numero, recMio, letti, universo, limite) {
    const mancanti = [];
    for (const k of universo) {
      if (String(k) === String(numero)) continue;
      const c = letti[String(k)];
      if (!c) { mancanti.push(String(k)); continue; }
      if (c.haPiazzola) continue;
      const d = -posizioneNelRecinto(recMio, c.pos, 0).distanza; // >0 fuori dalla mia piazzola
      if (d < limite) mancanti.push(String(k));
    }
    return mancanti;
  }

  /**
   * Lo STATO del pallino di un pezzo. `o` = { fascia, tracciato, profonditaIncerta, doppio }.
   *  - grigio:  tracciamento perso/limitato (nessun verde), oppure pezzo non in tabella;
   *  - giallo:  sul confine (fascia), dentro DUE o più piazzole sovrapposte, profondità incerta,
   *             stesso codice unico visto in due punti: da confermare;
   *  - verde:   dentro il recinto del SUO segnaposto (e niente di quanto sopra);
   *  - rosso:   fuori dal suo recinto, oppure dentro il recinto di un ALTRO;
   *  - cobalto: il recinto del suo segnaposto non è ancora stato inquadrato (da verificare).
   */
  function statoPezzo(segnaposto, p, recinti, opzioni) {
    const o = typeof opzioni === "number" ? { fascia: opzioni } : opzioni || {};
    const fascia = (o.fascia == null ? 0.3 : o.fascia) + (o.fasciaExtra || 0);
    if (o.tracciato === false) return { stato: "grigio", segno: "", motivo: "tracciamento perso" };
    if (segnaposto == null) return { stato: "grigio", segno: "?", motivo: "non è nella tabella" };
    const esiti = {};
    for (const k of Object.keys(recinti)) esiti[k] = posizioneNelRecinto(recinti[k], p, fascia).esito;
    const toccati = Object.keys(esiti).filter((k) => esiti[k] !== "fuori");
    if (toccati.length >= 2)
      return { stato: "giallo", segno: "?", motivo: `dentro piazzole sovrapposte (${toccati.join(" e ")}): da confermare` };
    const mio = esiti[String(segnaposto)];
    const altri = Object.keys(esiti).filter((k) => k !== String(segnaposto));
    const inAltro = altri.find((k) => esiti[k] === "dentro");
    const sulConfineAltro = altri.find((k) => esiti[k] === "confine");
    let r;
    if (mio === "dentro") r = { stato: "verde", segno: "✓", motivo: `dentro il recinto del ${segnaposto}` };
    else if (mio === "confine") r = { stato: "giallo", segno: "?", motivo: `sul confine del ${segnaposto}: da confermare` };
    else if (inAltro) r = { stato: "rosso", segno: "!", motivo: `è nel recinto del ${inAltro}, ma va al ${segnaposto}` };
    else if (mio === "fuori") r = { stato: "rosso", segno: "!", motivo: `fuori dal recinto del ${segnaposto}` };
    else if (sulConfineAltro) r = { stato: "giallo", segno: "?", motivo: `vicino al recinto del ${sulConfineAltro}: da confermare` };
    else r = { stato: "cobalto", segno: "", motivo: `recinto del ${segnaposto} non ancora inquadrato` };
    if (r.stato === "verde" || r.stato === "rosso") {
      if (o.profonditaIncerta) return { stato: "giallo", segno: "?", motivo: o.motivoIncerta || "profondità incerta (QR e hit-test non d'accordo): da confermare" };
      if (o.latoIgnoto) return { stato: "giallo", segno: "?", motivo: "grandezza del QR non riconosciuta: da confermare" };
      if (o.doppio) return { stato: "giallo", segno: "?", motivo: "stesso codice visto in due punti: da confermare" };
      if (o.versioneNonTorna) return { stato: "giallo", segno: "?", motivo: o.versioneNonTorna };
    }
    if (r.stato === "verde" && o.viciniMancanti && o.viciniMancanti.length)
      return { stato: "giallo", segno: "?", motivo: `vicini non controllati (${o.viciniMancanti.join(", ")}): inquadra anche quei cartelli` };
    return r;
  }

  /** Una serie S (stesso QR su più pezzi, senza n=): UN solo colore per tutta la serie, il più prudente. */
  function coloreSerie(stati) {
    const ordine = ["grigio", "rosso", "giallo", "cobalto", "verde"];
    for (const c of ordine) if (stati.includes(c)) return c;
    return "cobalto";
  }

  // ── stesse letture: si uniscono ──────────────────────────────────────────
  /**
   * Una lettura nuova di un testo già visto. `esistenti` = i pallini con LO STESSO testo
   * ({ pos, distanzaLettura }); `soglia` (metri) deve essere PIÙ GRANDE dell'errore 3D.
   *  - "nuovo":       testo mai visto;
   *  - "tieni":       è lo stesso pallino (entro soglia): non si ripete;
   *  - "sostituisci": stesso pallino, ma letto da molto più vicino (stima migliore);
   *  - "altro-punto": stesso testo, ma lontano oltre soglia: un ALTRO pezzo (serie S) o un errore.
   */
  function unisciLettura(esistenti, nuova, soglia) {
    const lista = Array.isArray(esistenti) ? esistenti : esistenti ? [esistenti] : [];
    if (!lista.length) return { azione: "nuovo", indice: -1 };
    if (!nuova || !nuova.pos) return { azione: "tieni", indice: 0 };
    const s = soglia == null ? 0.6 : soglia;
    let migliore = -1, dMin = Infinity;
    lista.forEach((e, i) => {
      const d = lunghezza(diff(e.pos, nuova.pos));
      if (d < dMin) { dMin = d; migliore = i; }
    });
    if (dMin > s) return { azione: "altro-punto", indice: -1, distanza: dMin };
    const e = lista[migliore];
    if (e.distanzaLettura != null && nuova.distanzaLettura != null && nuova.distanzaLettura < 0.6 * e.distanzaLettura)
      return { azione: "sostituisci", indice: migliore, distanza: dMin };
    return { azione: "tieni", indice: migliore, distanza: dMin };
  }
  /** Nello stesso fotogramma (o fra due tasselli) lo stesso testo conta UNA volta: si tiene il QR più grande. */
  function togliDoppioni(letture) {
    const per = new Map();
    for (const l of letture) {
      const k = l.testo;
      const v = per.get(k);
      if (!v || Math.abs(areaFirmata(l.angoli)) > Math.abs(areaFirmata(v.angoli))) per.set(k, l);
    }
    return [...per.values()];
  }

  /**
   * L'immagine della fotocamera AR: quale verso è quello giusto? Si prova il verso A; se non trova
   * niente si prova B. Si FISSA il verso solo quando un QR letto ha gli angoli in senso orario
   * (area positiva = immagine non a specchio).
   */
  function decidiVerso(fissato, risultatiA, risultatiB) {
    if (fissato) return fissato;
    if (risultatiA.some((r) => areaFirmata(r.angoli) > 0)) return "A";
    if (risultatiB.some((r) => areaFirmata(r.angoli) > 0)) return "B";
    return null;
  }

  return {
    somma, diff, scala, punto, vettoriale, lunghezza, normalizza,
    moltiplica, inverti, trasformaPunto, trasformaPunto4, trasformaDirezione, matriceDaPosa, asseY,
    pixelANdc, raggioDaNdc, proiettaSuSchermo, aBordo,
    centroQr, latoQrPx, areaFirmata, distanzaDaLato,
    normaleCartello, scegliPavimento, creaRecinto, coordNelRecinto, posizioneNelRecinto, statoPezzo,
    unisciLettura, togliDoppioni, decidiVerso,
    latoApparentePx, focalePx, stimaErrore, confrontaProfondita, coloreSerie, latiQr62, erroreCedimento, viciniMancanti,
    omografiaQuadrato, versioneDaImmagine, controllaVersione, viciniDaControllare, testoSerie,
    tipoVerde, erroreLato, versioneDaJsqr, ritaglioQr,
    ndcDaPixel, specchiaY, puntoDaAngoli, decidiVersoDalMoto, orientaCartello,
    omografia4, puntoCamera, posaQuadrato, suDaOrientamento, posaCartelloConGravita, daCameraAMappa, erroreModoPezzo, creaMappa, mappaInMondo,
  };
});
