/*
 * Visione AR (prototipo) — i DATI FINTI e la lettura dei QR.
 *
 * Tutti i codici sono FINTI: sono quelli delle etichette del banco
 * (BRAIN/prove/visione-banco/etichette-finte.json: FINTO…, FINT…, FNT…).
 * Ogni pezzo finto ha un segnaposto finto: numero DISPARI → 53, PARI → 54
 * (così sono metà e metà). Nome e quantità sono inventati.
 *
 * I cartelli dei segnaposto contengono il testo «SEGNAPOSTO-53-FINTO»:
 * testo chiaro, nessun dominio, e iBOM non lo riconosce (non è né un
 * indirizzo #/s/z/… né un codice M-053), quindi non si confonde mai coi veri.
 *
 * Qualsiasi altro QR (un'etichetta VERA) si IGNORA: niente pallino, niente memoria.
 */
(function (radice, fabbrica) {
  const D = fabbrica();
  if (typeof module === "object" && module.exports) module.exports = D;
  else radice.Dati = D;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SEGNAPOSTI = [53, 54];
  const NOMI = ["Staffa", "Piastra", "Flangia", "Supporto", "Distanziale", "Carter", "Perno", "Mensola", "Squadretta", "Coperchio", "Boccola", "Traversa"];

  const MASCHILI = new Set(["Supporto", "Distanziale", "Carter", "Perno", "Coperchio"]);

  function intervallo(prefisso, da, a, cifre) {
    const o = [];
    for (let i = da; i <= a; i++) o.push(prefisso + String(i).padStart(cifre, "0"));
    return o;
  }
  // gli stessi codici delle etichette finte già stampate (68)
  const CODICI = [
    ...intervallo("FINTO", 1, 8, 4),
    ...intervallo("FINT", 1, 2, 3),
    ...intervallo("FINTO", 101, 112, 4),
    ...intervallo("FINTO", 201, 206, 4), ...intervallo("FINTO", 211, 216, 4), ...intervallo("FINTO", 221, 226, 4),
    ...intervallo("FNT", 301, 306, 4), ...intervallo("FNT", 311, 316, 4), ...intervallo("FNT", 321, 326, 4),
    ...intervallo("FNT", 901, 902, 4),
    ...intervallo("FINTO", 401, 408, 4),
  ];

  // lato del QR in mm (solo i quadratini, senza margine): da etichette-finte.json (latoMm)
  // [codici, lato in mm, versione del QR] da etichette-finte.json (latoMm, versione)
  const LATI_MM = [
    [intervallo("FINTO", 1, 8, 4), 30.48, 7], [intervallo("FINT", 1, 2, 3), 31.24, 6], [intervallo("FINTO", 101, 112, 4), 33.19, 8],
    [intervallo("FINTO", 201, 206, 4), 31.24, 6], [intervallo("FINTO", 211, 216, 4), 33.53, 4], [intervallo("FINTO", 221, 226, 4), 33.53, 4],
    [intervallo("FNT", 301, 306, 4), 33.53, 4], [intervallo("FNT", 311, 316, 4), 31.92, 3], [intervallo("FNT", 321, 326, 4), 31.75, 2],
    [intervallo("FNT", 901, 902, 4), 30.48, 7], [intervallo("FINTO", 401, 408, 4), 43.86, 6],
  ];
  const LATO_DI = {}, VERSIONE_DI = {};
  for (const [codici, mm, v] of LATI_MM) for (const c of codici) { LATO_DI[c] = mm; VERSIONE_DI[c] = v; }
  /** Lato del QR stampato sul cartello del segnaposto (mm, solo quadratini). */
  const LATO_CARTELLO_MM = 150;
  /** Versione del QR del cartello: «SEGNAPOSTO-53-FINTO», correzione M → versione 1 (21 quadratini). */
  const VERSIONE_CARTELLO = 1;

  /** La tabella: codice → { segnaposto, nome, quantita, latoMm }. */
  const PEZZI = {};
  CODICI.forEach((codice, i) => {
    const n = parseInt(codice.replace(/\D/g, ""), 10);
    PEZZI[codice] = {
      codice,
      segnaposto: n % 2 === 1 ? 53 : 54,
      nome: `${NOMI[i % NOMI.length]} ${MASCHILI.has(NOMI[i % NOMI.length]) ? "finto" : "finta"} ${String(n).padStart(3, "0")}`,
      quantita: 1 + ((n * 7) % 12),
      latoMm: LATO_DI[codice],
      versione: VERSIONE_DI[codice],
    };
  });

  /** Il testo del cartello di un segnaposto. */
  const testoCartello = (numero) => `SEGNAPOSTO-${numero}-FINTO`;

  /**
   * Cosa c'è in un QR.
   *  { tipo: "segnaposto", numero }  — un cartello finto
   *  { tipo: "pezzo", codice, pezzo } — un'etichetta finta (pezzo = riga della tabella, o null)
   *  { tipo: "ignora" }               — tutto il resto (anche i codici VERI): non si tiene niente
   */
  function leggiQr(testo) {
    if (typeof testo !== "string") return { tipo: "ignora" };
    const t = testo.trim();
    const s = /^SEGNAPOSTO-(\d{1,5})-FINTO$/i.exec(t);
    if (s) return { tipo: "segnaposto", numero: parseInt(s[1], 10) };
    // il codice finto, dentro un indirizzo come quelli veri (…%2FFINTO0001_A%2310…) o nudo
    const m = /(FINTO\d{4}|FINT\d{3}|FNT\d{4})(?![0-9])/i.exec(t);
    if (m) {
      const codice = m[1].toUpperCase();
      // serie S: lo stesso QR su più pezzi (gr= senza n=)
      const serie = /[?&]gr=/i.test(t) && !/[?&]n=/i.test(t);
      return { tipo: "pezzo", codice, pezzo: PEZZI[codice] || null, serie, testo: t };
    }
    return { tipo: "ignora" };
  }

  return { SEGNAPOSTI, CODICI, PEZZI, LATO_CARTELLO_MM, VERSIONE_CARTELLO, testoCartello, leggiQr };
});
