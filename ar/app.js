/*
 * Visione AR (prototipo, dati FINTI) — la pagina.
 *
 * Due modi:
 *  - AR (WebXR immersive-ar + camera-access, Chrome Android con ARCore): i pallini restano
 *    AGGANCIATI nello spazio (XRAnchor) e si vedono anche quando il QR non si vede più;
 *    il cartello di un segnaposto genera la PIAZZOLA sul pavimento.
 *  - 2D (riserva, senza aggancio): pallini sopra il video SOLO mentre il QR si vede.
 *
 * Nessuna rete durante la sessione: niente fetch, niente ancore persistenti o «cloud».
 * La riserva zxing (se il lettore del telefono manca) si carica e si scalda PRIMA di «Avvia».
 */
(function () {
  "use strict";
  const G = window.Geo, D = window.Dati;
  const $ = (id) => document.getElementById(id);

  // ───────────────────────── impostazioni ─────────────────────────
  const PREDEFINITE = { modo: "solo", L: 4, P: 4, fascia: 0.3, gradi: 3, sogliaProf: 0.25, sogliaUnione: 0.6, latoIgnoto: 31, strategia: "E" };
  const S = Object.assign({}, PREDEFINITE);
  try { Object.assign(S, JSON.parse(localStorage.getItem("visione-ar") || "{}")); } catch (e) { /* niente memoria: si usano le predefinite */ }
  // 13/12: E diventa la predefinita per tutti (una volta sola); G, H, I disattivate → E
  try { if (!localStorage.getItem("visione-ar-predefinita-E") || ["G", "H", "I"].includes(S.strategia)) { S.strategia = "E"; localStorage.setItem("visione-ar-predefinita-E", "1"); localStorage.setItem("visione-ar", JSON.stringify(S)); } } catch (e) { S.strategia = "E"; }
  const salva = () => { try { localStorage.setItem("visione-ar", JSON.stringify(S)); } catch (e) { /* pazienza */ } };

  // ───────────────────────── 📦 SCATOLA NERA ─────────────────────────
  // Ogni passo delicato (cambio di modo, fotocamera, sessione AR) si scrive SUBITO nel telefono. Se la pagina
  // muore (crash del processo di Chrome), alla riapertura si legge dov'era arrivata. Chiusura pulita = «pagehide».
  const CHIAVE_SCATOLA = "visione-ar-scatola";
  const scatolaPrecedente = (() => { try { return JSON.parse(localStorage.getItem(CHIAVE_SCATOLA) || "null"); } catch (e) { return null; } })();
  const scatola = { id: Date.now().toString(36), aperta: new Date().toISOString(), finita: false, passi: [] };
  function memoria() {
    const m = performance.memory;
    return m ? `${Math.round(m.usedJSHeapSize / 1048576)}/${Math.round(m.jsHeapSizeLimit / 1048576)} MB` : "n.d.";
  }
  function passo(testo) {
    scatola.passi.push({ p: testo, ora: new Date().toISOString().slice(11, 23), ms: Math.round(performance.now()), mem: memoria() });
    if (scatola.passi.length > 200) scatola.passi.splice(0, scatola.passi.length - 200);
    try { localStorage.setItem(CHIAVE_SCATOLA, JSON.stringify(scatola)); } catch (e) { /* pieno o bloccato: pazienza */ }
  }
  window.addEventListener("pagehide", () => { scatola.finita = true; passo("pagina chiusa normalmente (pagehide)"); });
  const errori = [];
  window.addEventListener("error", (e) => { const t = "ERRORE: " + (e.message || e.type) + (e.error && e.error.stack ? " | " + String(e.error.stack).split("\n").slice(0, 3).join(" « ") : ""); errori.push(t); passo(t); });
  window.addEventListener("unhandledrejection", (e) => { const r = e.reason || {}; const t = "ERRORE (promessa): " + (r.message || r) + (r.stack ? " | " + String(r.stack).split("\n").slice(0, 3).join(" « ") : ""); errori.push(t); passo(t); });
  document.addEventListener("visibilitychange", () => passo("visibilità: " + document.visibilityState));
  /** Una chiamata rischiosa: un passo PRIMA e uno DOPO (o l'errore). */
  async function rischio(nome, fn) {
    passo("prima di " + nome);
    try { const r = await fn(); passo("dopo " + nome); return r; }
    catch (e) { passo(`ERRORE in ${nome}: ${e.name || ""} ${e.message || e}`); throw e; }
  }
  // ── LE STRATEGIE DI CAMBIO (bisezione guidata) ──
  // A: niente loseContext, i nostri oggetti GL cancellati uno per uno, 600 ms, poi la fotocamera
  // B: niente pulizia, 1500 ms, poi la fotocamera
  // C: RICARICA la pagina in modo Pezzo (?modo=pezzo): GPU e fotocamera pulite per forza. Predefinita.
  // D: quella del 13/12 (loseContext + 150 ms): ha fatto cadere Chrome sul Pixel. Solo per confronto.
  // E è la PREDEFINITA: sul Pixel (Chrome 158, PowerVR) 5 cambi su 5 senza cadute (13/12). G, H, I sono scritte nel codice
  // ma DISATTIVATE (piazzola in stand-by: non servono più per la bisezione).
  const STRATEGIE = {
    E: "ricarica la pagina con la sessione AR ancora aperta (niente session.end) — PREDEFINITA, provata sul Pixel",
    A: "spegnimento ordinato (ancore liberate prima della fine) + 1 s, poi fotocamera",
    F: "PROVA: spegnimento ordinato e uscita, senza fotocamera",
    B: "spegnimento ordinato + 1,5 s, niente pulizia",
    C: "spegnimento ordinato, poi ricarica in modo Pezzo",
    D: "⚠ quella caduta il 13/12 (end subito + loseContext + 150 ms), solo confronto",
  };
  const ORDINE_SICUREZZA = ["E", "A", "F", "B", "C", "D"];
  const CHIAVE_CADUTE = "visione-ar-strategie", CHIAVE_CAMBIO = "visione-ar-cambio";
  const leggiJson = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") || d; } catch (e) { return d; } };
  const scriviJson = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* pazienza */ } };
  const statStrategie = leggiJson(CHIAVE_CADUTE, {}); // { A: { riuscite, cadute } }
  function segnaStrategia(x, esito) {
    const st = statStrategie[x] || (statStrategie[x] = { riuscite: 0, cadute: 0 });
    st[esito]++; scriviJson(CHIAVE_CADUTE, statStrategie);
  }
  // un cambio era in corso quando la pagina è morta? (la scatola NON finita, o il cambio C ricaricato più volte)
  const cambioPrecedente = leggiJson(CHIAVE_CAMBIO, null);

  // ───────────────────────── stato ─────────────────────────
  const pezzi = []; // { id, testo, codice, pezzo, serie, pos, ancora, dist, incerta, el, visto2d }
  const cartelli = {}; // numero → { numero, pos, n, fonteN, ancora, yPav, fontePav, hitGiu, sorgenteGiu, targa }
  const attese = []; // hit-test in attesa: { tipo, info, raggio, dQr, posQr, sorgente, fotogrammi, camPos }
  let modoAttivo = null; // "ar" | "2d" | null
  let tracciato = true;
  let lettore = null, nomeLettore = "–";
  let giri = 0, giriAlSecondo = 0, ultimoConteggio = performance.now();
  let risoluzione = "–", batteria = "–";
  let progressivo = 0;
  const distanzeCartello = []; // (N69) le distanze a cui si è letto un cartello in AR
  const risposte = {}; // (N69) «ci sono altri segnaposti entro 4 m?» per piazzola: solo in memoria, nessuna scrittura
  let domandaAperta = null;

  // ───────────────────────── il lettore di QR ─────────────────────────
  const RISERVA_URL = "https://cdn.jsdelivr.net/npm/barcode-detector@3.2.3/dist/iife/ponyfill.js";
  const JSQR_URL = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js"; // la stessa di iBOM (desktop/package.json)
  const caricaScript = (src) => new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = src; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = () => no(new Error("non caricato: " + src));
    document.head.appendChild(s);
  });
  async function preparaLettore() {
    if ("BarcodeDetector" in window) {
      try {
        const f = await window.BarcodeDetector.getSupportedFormats();
        if (f.includes("qr_code")) { lettore = new window.BarcodeDetector({ formats: ["qr_code"] }); nomeLettore = "lettore del telefono"; return; }
      } catch (e) { /* si prova la riserva */ }
    }
    // riserva: si carica ORA (prima della sessione) e si scalda, così dopo non va più in rete
    await new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = RISERVA_URL; s.crossOrigin = "anonymous";
      s.onload = ok; s.onerror = () => no(new Error("riserva non caricata"));
      document.head.appendChild(s);
    });
    const C = window.BarcodeDetectionAPI && window.BarcodeDetectionAPI.BarcodeDetector;
    if (!C) throw new Error("riserva vuota");
    lettore = new C({ formats: ["qr_code"] });
    const c = document.createElement("canvas"); c.width = c.height = 32;
    await lettore.detect(c); // scarica il wasm adesso, non durante la sessione
    nomeLettore = "riserva zxing";
  }

  // ───────────────────────── l'aspetto: pallini e targhe ─────────────────────────
  const strato = () => $("strato");
  function creaPallino() {
    const el = document.createElement("div");
    el.className = "pallino";
    el.innerHTML = '<div class="alone"></div><div class="sfera"></div><div class="riflesso"></div><div class="numero"></div><div class="segno"></div><div class="scheda"></div>';
    strato().appendChild(el);
    return el;
  }
  function disegnaPallino(el, d) {
    el.style.transform = `translate(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px)`;
    el.dataset.stato = d.stato;
    el.classList.toggle("a-bordo", !!d.aBordo);
    el.classList.toggle("dettagli", S.modo === "dettagli");
    const num = el.children[3], segno = el.children[4], scheda = el.children[5];
    const n = String(d.numero);
    if (num.textContent !== n) { num.textContent = n; num.dataset.lung = String(n.length); }
    if (segno.textContent !== (d.segno || "")) segno.textContent = d.segno || "";
    const html = d.scheda || "";
    if (scheda.dataset.h !== html) { scheda.innerHTML = html; scheda.dataset.h = html; }
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function schedaDi(p, st) {
    const r = p.pezzo;
    return `<b>${esc(p.codice)}</b>` +
      (r ? `<span>${esc(r.nome)}</span><span>Q.tà ${r.quantita} · va al ${r.segnaposto}</span>` : "<span>non è nella tabella</span>") +
      `<i>${esc(st.motivo || "")}</i>`;
  }
  function creaTarga(numero) {
    const el = document.createElement("div");
    el.className = "targa";
    el.innerHTML = `<small>PIAZZOLA</small><b>${numero}</b>`;
    strato().appendChild(el);
    return el;
  }

  // ───────────────────────── avvisi ─────────────────────────
  let timerAvviso = null;
  function avviso(testo, tipo) {
    const a = $("avviso");
    a.textContent = testo; a.dataset.tipo = tipo || "info"; a.hidden = false;
    clearTimeout(timerAvviso);
    timerAvviso = setTimeout(() => { a.hidden = true; }, 3500);
  }
  function fisso(testo) { // scritta che resta finché la causa resta
    const f = $("fisso");
    if (!testo) { f.hidden = true; f.textContent = ""; return; }
    f.textContent = testo; f.hidden = false;
  }

  function aggiornaTesta() {
    const conta = { verde: 0, rosso: 0, giallo: 0, cobalto: 0, grigio: 0 };
    for (const p of pezzi) if (p.ultimoStato) conta[p.ultimoStato]++;
    $("cPezzi").textContent = String(pezzi.length);
    $("cVerdi").textContent = String(conta.verde);
    $("cRossi").textContent = String(conta.rosso);
    $("cGialli").textContent = String(conta.giallo);
    $("cPiazzole").textContent = Object.values(cartelli).filter((c) => c.n).map((c) => c.numero).join(" · ") || "nessuna";
    const dc = distanzeCartello.length ? ` · cartello letto fino a ${fmt(Math.max(...distanzeCartello))} m` : "";
    const pz = modoAttivo === "2d" ? ` · fuoco ${camInfo.fuoco} · QR 33 mm fino a ${distMax33 == null ? "–" : fmt(distMax33) + " m"} · cambio ${cambioMs.pezzo ?? "–"} ms` : (cambioMs.segnaposto != null ? ` · cambio ${cambioMs.segnaposto} ms` : "");
    $("diag").textContent = `${modoAttivo === "ar" ? "📍 AR" : "🔩 PEZZO"} · camera ${modoAttivo === "2d" ? camInfo.risoluzione : risoluzione} · ${giriAlSecondo.toFixed(1)} giri/s · batteria ${batteria}${pz} · ${nomeLettore}${dc}`;
  }
  function contaGiro() {
    giri++;
    const t = performance.now();
    if (t - ultimoConteggio >= 1000) { giriAlSecondo = (giri * 1000) / (t - ultimoConteggio); giri = 0; ultimoConteggio = t; }
  }
  async function seguiBatteria() {
    try {
      const b = await navigator.getBattery();
      const f = () => { batteria = `${Math.round(b.level * 100)}%${b.charging ? " in carica" : ""}`; };
      f(); b.addEventListener("levelchange", f); b.addEventListener("chargingchange", f);
    } catch (e) { batteria = "n.d."; }
  }

  // ───────────────────────── impostazioni in pagina ─────────────────────────
  function mostraErrore() {
    const e = G.stimaErrore({ profondita: S.P, gradi: S.gradi });
    const cm = (m) => Math.round(m * 100);
    const t = `Stima d'errore usata: orientamento del cartello ${S.gradi}° a ${S.P} m = ${cm(e.orientamento)} cm + posizione cartello ${cm(e.cartello)} + deriva ${cm(e.deriva)} + profondità del pezzo ${cm(e.pezzo)} = ${cm(e.totale)} cm. Fascia di confine: ${cm(S.fascia)} cm.`;
    document.querySelectorAll(".stimaErrore").forEach((el) => {
      el.textContent = t;
      el.classList.toggle("allarme", S.fascia + 1e-9 < e.totale);
    });
    document.querySelectorAll(".sogliaInfo").forEach((el) => {
      el.textContent = S.sogliaUnione <= e.totale
        ? `ATTENZIONE: la soglia per unire due letture (${cm(S.sogliaUnione)} cm) non è più grande dell'errore (${cm(e.totale)} cm).`
        : `Due letture dello stesso QR a meno di ${cm(S.sogliaUnione)} cm = un pallino solo.`;
      el.classList.toggle("allarme", S.sogliaUnione <= e.totale);
    });
    document.querySelectorAll(".misuraPiazzola").forEach((el) => { el.textContent = `${fmt(S.L)}×${fmt(S.P)} m`; });
  }
  const fmt = (v) => String(Math.round(v * 100) / 100).replace(".", ",");
  function collegaCampi() {
    const campi = [["L", 1], ["P", 1], ["fascia", 0.01], ["gradi", 1], ["sogliaProf", 0.01], ["sogliaUnione", 0.01], ["latoIgnoto", 1]];
    for (const [k, molt] of campi) {
      document.querySelectorAll(`[data-imp="${k}"]`).forEach((inp) => {
        inp.value = String(Math.round((S[k] / molt) * 100) / 100);
        inp.addEventListener("change", () => {
          const v = parseFloat(String(inp.value).replace(",", "."));
          if (!(v > 0)) { inp.value = String(S[k] / molt); return; }
          S[k] = v * molt; salva();
          document.querySelectorAll(`[data-imp="${k}"]`).forEach((o) => { if (o !== inp) o.value = inp.value; });
          mostraErrore();
        });
      });
    }
    mostraErrore();
  }
  function cambiaModo(m) {
    S.modo = m; salva();
    document.querySelectorAll("[data-modo]").forEach((b) => b.classList.toggle("scelto", b.dataset.modo === m));
    const td = $("tastoDettagli"); if (td) td.textContent = m === "dettagli" ? "👁 Dettagli completi" : "👁 Solo segnaposto";
    document.querySelectorAll("#strato .pallino").forEach((el) => el.classList.toggle("dettagli", m === "dettagli"));
  }

  // ───────────────────────── (N69) la domanda sui vicini ─────────────────────────
  function apriDomanda(numero) {
    domandaAperta = numero;
    $("domandaNumero").textContent = String(numero);
    $("domanda").hidden = false;
  }
  function rispondi(r) {
    if (domandaAperta == null) return;
    risposte[domandaAperta] = r; // solo in memoria: nessuna scrittura
    avviso(r === "no" ? `Piazzola ${domandaAperta}: nessun altro segnaposto vicino, i verdi si accendono.` : `Piazzola ${domandaAperta}: resta giallo finché non leggi i cartelli vicini.`, r === "no" ? "info" : "giallo");
    domandaAperta = null;
    $("domanda").hidden = true;
  }

  // ───────────────────────── AZZERA ─────────────────────────
  function azzera() {
    for (const p of pezzi.splice(0)) { if (sessione && p.ancora && p.ancora.delete) try { p.ancora.delete(); } catch (e) { /* già andata */ } p.el.remove(); }
    for (const k of Object.keys(cartelli)) {
      const c = cartelli[k];
      if (sessione && c.ancora && c.ancora.delete) try { c.ancora.delete(); } catch (e) { /* già andata */ }
      if (sessione && c.sorgenteGiu) try { c.sorgenteGiu.cancel(); } catch (e) { /* già andata */ }
      if (c.targa) c.targa.remove();
      if (c.el) c.el.remove();
      delete cartelli[k];
    }
    for (const k of Object.keys(risposte)) delete risposte[k];
    distanzeCartello.length = 0; domandaAperta = null; $("domanda").hidden = true;
    osservazioni.clear();
    for (const a of attese.splice(0)) if (sessione && a.sorgente) try { a.sorgente.cancel(); } catch (e) { /* già andata */ }
    avviso("Azzerato: nessun pallino, nessuna piazzola.");
  }

  // ═════════════════════════ MODO AR ═════════════════════════
  let sessione = null, gl = null, binding = null, spazio = null, spazioTipo = "", strato3d = null;
  let progLinee = null, progCamera = null, fbo = null, fboTex = null, fboW = 0, fboH = 0, bufQuad = null, bufLinee = null;
  // Il verso dell'immagine letta: `versoLettura` è come la copiamo (A o B, si alternano finché il lettore
  // non trova niente); `capovolta` (rispetto ad A) si DECIDE dal movimento (G.decidiVersoDalMoto), mai a caso.
  let versoLettura = "A", lettoAlmenoUno = false, capovolta = null, inLettura = false, ultimaLettura = 0;
  const osservazioni = new Map(); // testo → ultime letture (per decidere il verso)
  let ultimeLetture = { t: 0, letture: [], w: 1, h: 1 }; // per la DIAGNOSI
  let diagnosi = false;
  let funzioni = { hit: false, ancore: false, piani: false };

  function compila(vs, fs) {
    const p = gl.createProgram();
    for (const [tipo, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function preparaGl() {
    if (progLinee && progCamera && bufQuad && bufLinee) return; // si riusano (stesso contesto)
    progLinee = compila(
      "attribute vec3 p; attribute vec4 c; uniform mat4 P; uniform mat4 V; varying vec4 vc; void main(){ vc=c; gl_Position=P*V*vec4(p,1.0); }",
      "precision mediump float; varying vec4 vc; void main(){ gl_FragColor=vc; }");
    // la fotocamera copiata in un framebuffer nostro, per leggerne i pixel (verso A o B)
    progCamera = compila(
      "attribute vec2 q; uniform float giu; varying vec2 uv; void main(){ float v=q.y*0.5+0.5; uv=vec2(q.x*0.5+0.5, giu>0.5 ? 1.0-v : v); gl_Position=vec4(q,0.0,1.0); }",
      "precision mediump float; uniform sampler2D t; varying vec2 uv; void main(){ gl_FragColor=texture2D(t,uv); }");
    bufQuad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufQuad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    bufLinee = gl.createBuffer();
  }
  function preparaFbo(w, h) {
    if (fbo && fboW === w && fboH === h) return;
    if (fbo) { gl.deleteFramebuffer(fbo); gl.deleteTexture(fboTex); }
    fboTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
    fboW = w; fboH = h;
  }
  /** Copia l'immagine della fotocamera (texture valida solo in questo fotogramma) e ne legge i pixel. */
  function leggiCamera(view) {
    const cam = view.camera;
    const tex = binding.getCameraImage(cam);
    if (!tex) return null;
    const k = Math.min(1, 2048 / Math.max(cam.width, cam.height));
    const w = Math.round(cam.width * k), h = Math.round(cam.height * k);
    risoluzione = `${cam.width}×${cam.height}`;
    preparaFbo(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(progCamera);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(gl.getUniformLocation(progCamera, "t"), 0);
    const v = versoLettura;
    gl.uniform1f(gl.getUniformLocation(progCamera, "giu"), v === "A" ? 1 : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufQuad);
    const a = gl.getAttribLocation(progCamera, "q");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(a);
    const px = new Uint8ClampedArray(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // readPixels parte dal BASSO del framebuffer. In A lo shader mette in basso la t = 1 della texture,
    // in B la t = 0. Quale delle due sia l'ALTO dell'immagine NON lo dice la documentazione
    // (prova del 13/12: era capovolta): lo decide il movimento, vedi analizza().
    return { img: new ImageData(px, w, h), w, h, verso: v };
  }

  let fineSessione = null; // chi aspetta l'evento 'end'
  let primoDetectAR = false;
  let leggiCambioAr = false; // dopo una ricarica in modo AR: il primo fotogramma chiude il cambio
  /** Strategia A: cancella i NOSTRI oggetti GL uno per uno (ognuno col suo passo). Il contesto resta. */
  function puliziaUnoPerUno() {
    if (!gl) return;
    const via = [["deleteFramebuffer(lettura)", () => fbo && gl.deleteFramebuffer(fbo)], ["deleteTexture(lettura)", () => fboTex && gl.deleteTexture(fboTex)],
      ["deleteBuffer(quadrato)", () => bufQuad && gl.deleteBuffer(bufQuad)], ["deleteBuffer(linee)", () => bufLinee && gl.deleteBuffer(bufLinee)],
      ["deleteProgram(linee)", () => progLinee && gl.deleteProgram(progLinee)], ["deleteProgram(fotocamera)", () => progCamera && gl.deleteProgram(progCamera)]];
    for (const [nome, fn] of via) { passo("prima di " + nome); try { fn(); passo("dopo " + nome); } catch (e) { passo(`ERRORE in ${nome}: ${e.message}`); } }
    fbo = null; fboTex = null; fboW = 0; fboH = 0; bufQuad = null; bufLinee = null; progLinee = null; progCamera = null;
  }
  /** Strategia D (quella caduta il 13/12): loseContext. Solo per confronto. */
  function rilasciaGl() {
    if (!gl) return;
    puliziaUnoPerUno();
    passo("prima di WEBGL_lose_context.loseContext()");
    try { const ext = gl.getExtension("WEBGL_lose_context"); if (ext) ext.loseContext(); } catch (e) { passo("loseContext errore: " + e.message); }
    passo("dopo loseContext");
    gl = null; binding = null; strato3d = null; spazio = null;
  }
  const attesa = async (ms) => { passo(`attesa iniziata ${ms} ms`); await new Promise((ok) => setTimeout(ok, ms)); passo("attesa finita"); };

  async function avviaAR() {
    passo("requestSession chiesta");
    const scena = $("scena");
    const init = {
      requiredFeatures: ["camera-access", "dom-overlay"],
      optionalFeatures: ["hit-test", "anchors", "plane-detection", "local-floor"],
      domOverlay: { root: scena },
    };
    sessione = await rischio("requestSession", () => navigator.xr.requestSession("immersive-ar", init));
    // il contesto WebGL si RIUSA fra una sessione e l'altra (mai loseContext: il 13/12 Chrome è morto lì)
    if (!gl || gl.isContextLost()) {
      const tela = document.createElement("canvas");
      tela.addEventListener("webglcontextlost", () => passo("webglcontextlost"));
      tela.addEventListener("webglcontextrestored", () => passo("webglcontextrestored"));
      gl = tela.getContext("webgl2", { xrCompatible: true, alpha: true, antialias: true }) || tela.getContext("webgl", { xrCompatible: true, alpha: true });
      fbo = null; fboTex = null; fboW = 0; fboH = 0; progLinee = null; progCamera = null; bufQuad = null; bufLinee = null;
      passo("contesto WebGL nuovo");
    } else passo("contesto WebGL riusato");
    if (gl.makeXRCompatible) await rischio("makeXRCompatible", () => gl.makeXRCompatible());
    passo("prima di XRWebGLLayer");
    strato3d = new XRWebGLLayer(sessione, gl);
    passo("dopo XRWebGLLayer");
    sessione.updateRenderState({ baseLayer: strato3d });
    binding = new XRWebGLBinding(sessione, gl);
    passo("XRWebGLBinding pronto");
    try { spazio = await sessione.requestReferenceSpace("local-floor"); spazioTipo = "local-floor"; }
    catch (e) { spazio = await sessione.requestReferenceSpace("local"); spazioTipo = "local"; }
    const abilitate = sessione.enabledFeatures ? [...sessione.enabledFeatures] : [];
    funzioni = {
      hit: !!sessione.requestHitTestSource && (!abilitate.length || abilitate.includes("hit-test")),
      ancore: typeof XRFrame !== "undefined" && !!XRFrame.prototype.createAnchor && (!abilitate.length || abilitate.includes("anchors")),
      piani: abilitate.includes("plane-detection"),
    };
    preparaGl();
    modoAttivo = "ar";
    document.body.classList.add("in-ar");
    aggiornaTastiModo();
    $("tastoTorcia").disabled = true;
    $("tastoTorcia").title = "In realtà aumentata la fotocamera la gestisce ARCore: niente torcia";
    avviso(`Realtà aumentata avviata (${spazioTipo}${funzioni.hit ? ", hit-test" : ""}${funzioni.ancore ? ", ancore" : ""}${funzioni.piani ? ", piani" : ""}).`);
    sessione.addEventListener("end", () => {
      passo(`evento 'end' della sessione AR ricevuto (frame ${numFrame}, detect in corso: ${inLettura ? "SÌ" : "no"}, readPixels in corso: no — è sincrono dentro il fotogramma)`);
      dopoEnd = true;
      if (window.__guastoXrDopoEnd) for (const an of (window.__ancoreTenute || []).splice(0)) an.delete(); // SOLO per la prova: il vecchio errore
      if (window.__guastoGlDopoEnd && gl) gl.clear(gl.COLOR_BUFFER_BIT); // SOLO per la prova: il guasto finto «tocco GL dopo end»
      passo("dopo end: variabili a null (solo JavaScript)");
      modoAttivo = null; sessione = null;
      binding = null; strato3d = null; spazio = null; // il contesto GL resta (si riusa)
      if (fineSessione) { passo("dopo end: sveglio chi aspetta la fine"); const f = fineSessione; fineSessione = null; f(); }
      else if (!(cambio && cambio.verso === "pezzo")) { passo("dopo end: prima di togliere la classe in-ar (DOM)"); document.body.classList.remove("in-ar"); passo("dopo end: prima di mostraInizio (DOM)"); mostraInizio(); }
    });
    sessione.requestAnimationFrame(fotogramma);
    passo("sessione AR partita");
  }

  /** Posizione nel mondo di un pallino o cartello (ancora → posa di adesso). */
  function posAttuale(cosa, frame) {
    if (cosa.ancora && frame) {
      if (frame.trackedAnchors && !frame.trackedAnchors.has(cosa.ancora)) return cosa.pos; // ancora persa: ultima posa nota
      const posa = frame.getPose(cosa.ancora.anchorSpace, spazio);
      if (posa) {
        const p = posa.transform.position;
        cosa.pos = [p.x, p.y, p.z];
        if (cosa.nLocale) {
          const o = posa.transform.orientation;
          cosa.n = G.trasformaDirezione(G.matriceDaPosa([0, 0, 0], [o.x, o.y, o.z, o.w]), cosa.nLocale);
        }
      }
    }
    return cosa.pos;
  }
  async function aggancia(cosa, pos, frame) {
    cosa.pos = pos;
    if (!funzioni.ancore) return;
    try {
      cosa.ancora = await frame.createAnchor(new XRRigidTransform({ x: pos[0], y: pos[1], z: pos[2] }), spazio);
    } catch (e) { cosa.ancora = null; /* resta fisso nello spazio di riferimento */ }
  }

  const luceDi = (img) => (x, y) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= img.width || yi >= img.height) return 255;
    const i = (yi * img.width + xi) * 4;
    return (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3;
  };
  function jsqrSulRitaglio(img, angoli) {
    const r = G.ritaglioQr(angoli, img.width, img.height);
    if (r.w < 21 || r.h < 21) return null;
    const pezzo = new Uint8ClampedArray(r.w * r.h * 4);
    for (let y = 0; y < r.h; y++) pezzo.set(img.data.subarray(((r.y + y) * img.width + r.x) * 4, ((r.y + y) * img.width + r.x + r.w) * 4), y * r.w * 4);
    try { return window.jsQR(pezzo, r.w, r.h, { inversionAttempts: "dontInvert" }); } catch (e) { return null; }
  }
  const latoDi = (info) => (info.tipo === "segnaposto" ? D.LATO_CARTELLO_MM / 1000 : ((info.pezzo && info.pezzo.latoMm) || S.latoIgnoto) / 1000);
  async function analizza(lettura, foto) {
    let ris = [];
    try { ris = await lettore.detect(lettura.img); } catch (e) { ris = []; }
    if (!sessione) return; // la sessione è finita mentre leggeva: niente hit-test su una sessione morta
    if (!primoDetectAR) { primoDetectAR = true; passo("primo detect in AR"); }
    contaGiro();
    if (!ris.length && !lettoAlmenoUno) { versoLettura = versoLettura === "A" ? "B" : "A"; return; } // il lettore può non leggere un QR a specchio
    if (ris.length) lettoAlmenoUno = true;
    // tutti gli angoli riportati nell'immagine "A"
    const letture = G.togliDoppioni(ris.map((r) => ({
      testo: r.rawValue,
      angoli: lettura.verso === "B" ? G.specchiaY(r.cornerPoints, lettura.h) : r.cornerPoints.map((c) => ({ x: c.x, y: c.y })),
    }))).filter((l) => D.leggiQr(l.testo).tipo !== "ignora");
    ultimeLetture = { t: performance.now(), letture, w: lettura.w, h: lettura.h };
    if (capovolta === null) {
      for (const l of letture) {
        const lista = osservazioni.get(l.testo) || [];
        lista.push({ angoli: l.angoli, w: lettura.w, h: lettura.h, proiezione: foto.proiezione, posa: foto.posa });
        if (lista.length > 6) lista.shift();
        osservazioni.set(l.testo, lista);
        const v = G.decidiVersoDalMoto(lista, latoDi(D.leggiQr(l.testo)));
        statoVerso = v;
        if (v.capovolta !== null) { capovolta = v.capovolta; avviso(`Verso dell'immagine deciso dal movimento: ${capovolta ? "capovolta" : "dritta"}.`); break; }
      }
      if (capovolta === null) return; // nessun pallino finché il verso non è deciso
    }
    for (const l of letture) {
      const info = D.leggiQr(l.testo);
      const latoM = latoDi(info);
      const pt = G.puntoDaAngoli(l.angoli, lettura.w, lettura.h, capovolta, foto.proiezione, foto.posa, latoM);
      if (!pt || pt.dQr > 15) continue;
      const raggio = pt.raggio, dQr = pt.dQr, posQr = pt.pos;
      if (info.tipo === "segnaposto") {
        const avanti = G.normalizza(G.trasformaDirezione(foto.posa, [0, 0, -1]));
        ultimoCartelloVisto = { numero: info.numero, Z: G.punto(G.diff(posQr, raggio.origine), avanti), t: performance.now() };
      }
      // (X) la versione con jsQR sul ritaglio: SOLO per i pezzi (per loro la profondità dipende dal tipo di etichetta).
      // Il cartello ha il lato noto (150 mm): il suo controllo è il MURO (hit-test d'accordo con la grandezza).
      let ctrlV = { ok: true, motivo: "" };
      if (info.tipo === "pezzo") {
        const vAttesa = info.pezzo ? info.pezzo.versione : null;
        const giaBuono = pezzi.some((p) => p.testo === info.testo && p.versioneNonTorna === null && p.pos && G.lunghezza(G.diff(p.pos, posQr)) <= S.sogliaUnione);
        const angoliLetti = lettura.verso === "B" ? G.specchiaY(l.angoli, lettura.h) : l.angoli; // il ritaglio si fa sull'immagine come letta
        ctrlV = giaBuono ? { ok: true, motivo: "" }
          : window.jsQR ? G.controllaVersione(vAttesa, G.versioneDaJsqr(jsqrSulRitaglio(lettura.img, angoliLetti)))
            : { ok: false, motivo: "jsQR non caricato: versione del QR non verificata" };
      }
      const attesa = { tipo: info.tipo, info, raggio, dQr, posQr, camPos: raggio.origine, fotogrammi: 0, sorgente: null, versione: ctrlV,
        angoli: l.angoli, w: lettura.w, h: lettura.h, foto };
      if (funzioni.hit) {
        const o = raggio.origine, d = raggio.direzione;
        const base = { space: spazio, offsetRay: new XRRay({ x: o[0], y: o[1], z: o[2], w: 1 }, { x: d[0], y: d[1], z: d[2], w: 0 }) };
        // il cartello: solo PIANI (la normale di un piano è affidabile); i pezzi: anche punti
        try { attesa.sorgente = await sessione.requestHitTestSource(info.tipo === "pezzo" ? { ...base, entityTypes: ["plane", "point"] } : base); }
        catch (e) {
          try { attesa.sorgente = info.tipo === "pezzo" ? await sessione.requestHitTestSource(base) : null; } catch (e2) { attesa.sorgente = null; }
        }
      }
      attese.push(attesa);
    }
  }
  let statoVerso = { capovolta: null, moto: 0, errori: null };

  /** Un hit-test in attesa ha risposto (o ha finito il tempo): si decide il pallino o il cartello. */
  async function concludi(a, frame, risultato) {
    if (a.sorgente) try { a.sorgente.cancel(); } catch (e) { /* già andata */ }
    let dHit = null, normaleHit = null;
    if (risultato) {
      const t = risultato.getPose(spazio).transform;
      const p = [t.position.x, t.position.y, t.position.z];
      dHit = G.punto(G.diff(p, a.raggio.origine), a.raggio.direzione);
      const o = t.orientation;
      normaleHit = G.asseY([o.x, o.y, o.z, o.w]);
    }
    const prof = G.confrontaProfondita(a.dQr, dHit, S.sogliaProf);
    if (a.tipo === "pezzo") {
      const stessi = pezzi.filter((p) => p.testo === a.info.testo);
      const u = G.unisciLettura(stessi.map((p) => ({ pos: p.pos, distanzaLettura: p.dist })), { pos: a.posQr, distanzaLettura: a.dQr }, S.sogliaUnione);
      if (u.azione === "tieni") { const p = stessi[u.indice]; p.lampo = performance.now(); return; }
      let p;
      if (u.azione === "sostituisci") {
        p = stessi[u.indice];
        if (p.ancora && p.ancora.delete) try { p.ancora.delete(); } catch (e) { /* già andata */ }
        p.ancora = null;
      } else {
        p = { id: ++progressivo, testo: a.info.testo, codice: a.info.codice, pezzo: a.info.pezzo, serie: a.info.serie, el: creaPallino() };
        pezzi.push(p);
        if (u.azione === "altro-punto" && !a.info.serie) for (const q of pezzi) if (q.codice === p.codice) q.doppio = true;
        const r = a.info.pezzo;
        avviso(r ? `${a.info.codice} → segnaposto ${r.segnaposto}` : `${a.info.codice}: non è nella tabella`);
      }
      p.dist = a.dQr; p.incerta = prof.incerta; p.controllo = prof.controllo;
      p.motivoIncerta = prof.controllo === "assente" ? "hit-test senza risposta: da confermare" : undefined;
      p.latoIgnoto = !(a.info.pezzo && a.info.pezzo.latoMm);
      p.latoCerto = !p.latoIgnoto; // i QR finti hanno il lato vero (dal generatore)
      p.versioneNonTorna = a.versione.ok ? null : a.versione.motivo;
      await aggancia(p, a.posQr, frame);
      return;
    }
    // il cartello di un segnaposto
    const numero = a.info.numero;
    let c = cartelli[numero];
    // (N69) a che distanza si legge il cartello dentro l'AR: si misura e si mostra
    distanzeCartello.push(a.dQr);
    if (c) { c.ultimaDist = a.dQr; c.maxDist = Math.max(c.maxDist || 0, a.dQr); }
    if (c && c.n && !c.daMappa && G.lunghezza(G.diff(c.pos, a.posQr)) <= S.sogliaUnione) return; // già fatto
    if (!c) { c = cartelli[numero] = { numero, targa: creaTarga(numero), el: creaPallino(), ultimaDist: a.dQr, maxDist: a.dQr }; }
    // L'ORIENTAMENTO dai 4 angoli del QR (lato noto 150 mm + intrinseci della vista): il muro di ARCore non serve
    const or = G.orientaCartello({ angoli: a.angoli, w: a.w, h: a.h, capovolta, proiezione: a.foto.proiezione, posa: a.foto.posa, latoM: D.LATO_CARTELLO_MM / 1000, centro: a.posQr });
    c.orienta = or;
    // i numeri per la DIAGNOSI
    c.dQr = a.dQr; c.dHit = dHit;
    c.gradiMuro = normaleHit ? (Math.asin(Math.min(1, Math.abs(normaleHit[1]) / (G.lunghezza(normaleHit) || 1))) * 180) / Math.PI : null;
    // il muro di ARCore e l'hit-test, SE ci sono, solo come conferma
    c.dubbio = "";
    if (dHit != null) {
      const nMuro = G.normaleCartello(normaleHit, a.posQr, a.camPos, 15).n;
      const nPnp = G.normalizza([or.n[0], 0, or.n[2]]);
      const scarto = nMuro && nPnp ? (Math.acos(Math.min(1, Math.abs(G.punto(nMuro, nPnp)))) * 180) / Math.PI : null;
      if (prof.incerta) c.dubbio = `profondità: grandezza ${fmt(a.dQr)} m, hit-test ${fmt(dHit)} m: non tornano`;
      else if (scarto != null && scarto > 15) c.dubbio = `direzione: angoli del QR e muro di ARCore differiscono di ${Math.round(scarto)}°`;
    }
    if (c.ancora && c.ancora.delete) try { c.ancora.delete(); } catch (e) { /* già andata */ }
    c.ancora = null;
    await aggancia(c, a.posQr, frame);
    c.dist = a.dQr;
    if (or.storto || or.ambiguo) {
      c.n = null; c.nLocale = null; c.fonteN = "angoli del QR";
      c.motivo = or.storto
        ? `cartello storto (inclinato di ${Math.round(Math.abs(or.phi))}°): appendilo dritto`
        : `da qui la direzione del cartello è incerta (${Math.round(or.psi)}° o ${Math.round(or.psiOpposto)}°): avvicinati a 2-3 m e rileggilo`;
      avviso(`Cartello ${numero}: ${c.motivo}. La piazzola NON si disegna.`, "giallo");
      return;
    }
    const nOr = G.normalizza([or.n[0], 0, or.n[2]]);
    c.n = nOr; c.nLocale = nOr; c.fonteN = "angoli del QR";
    c.motivo = "";
    c.daMappa = false;
    avviso(`Piazzola ${numero}: ${fmt(S.L)}×${fmt(S.P)} m davanti al cartello${c.dubbio ? " (DA CONFERMARE: " + c.dubbio + ")" : ""}.`, c.dubbio ? "giallo" : "info");
    if (!c.dubbio) await dallaMappa(c, frame);
    // il pavimento: hit-test verso il BASSO dal cartello (resta acceso finché trova)
    if (funzioni.hit && !c.sorgenteGiu) {
      try {
        c.sorgenteGiu = await sessione.requestHitTestSource({
          space: spazio,
          offsetRay: new XRRay({ x: a.posQr[0], y: a.posQr[1], z: a.posQr[2], w: 1 }, { x: 0, y: -1, z: 0, w: 0 }),
        });
      } catch (e) { c.sorgenteGiu = null; }
    }
  }

  function pianiOrizzontali(frame) {
    const ys = [];
    if (!funzioni.piani || !frame.detectedPlanes) return ys;
    frame.detectedPlanes.forEach((pl) => {
      if (pl.orientation !== "horizontal") return;
      const posa = frame.getPose(pl.planeSpace, spazio);
      if (posa) ys.push(posa.transform.position.y);
    });
    return ys;
  }

  function geometriaRecinto(rec, t) {
    // una cornice gialla spessa, sollevata e "fluttuante", più un velo e una staccionata bassa
    const v = [];
    const y = rec.y + 0.04 + 0.03 * Math.sin(t / 350);
    const L = rec.L, P = rec.P, w = 0.12;
    const pt = (a, b, h) => { const p = G.somma(G.somma(rec.origine, G.scala(rec.t, a)), G.scala(rec.n, b)); return [p[0], y + (h || 0), p[2]]; };
    const tri = (p1, p2, p3, c1, c2, c3) => { v.push(...p1, ...c1, ...p2, ...c2, ...p3, ...c3); };
    const quad = (a, b, c, d, ca, cb, cc, cd) => { tri(a, b, c, ca, cb, cc); tri(a, c, d, ca, cc, cd); };
    const G1 = [1, 0.86, 0, 0.95], VELO = [1, 0.86, 0, 0.13], SU = [1, 0.86, 0, 0], GIU = [1, 0.86, 0, 0.45];
    const fuori = [[-L / 2 - w / 2, -w / 2], [L / 2 + w / 2, -w / 2], [L / 2 + w / 2, P + w / 2], [-L / 2 - w / 2, P + w / 2]];
    const dentro = [[-L / 2 + w / 2, w / 2], [L / 2 - w / 2, w / 2], [L / 2 - w / 2, P - w / 2], [-L / 2 + w / 2, P - w / 2]];
    quad(pt(...dentro[0]), pt(...dentro[1]), pt(...dentro[2]), pt(...dentro[3]), VELO, VELO, VELO, VELO);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(pt(...fuori[i]), pt(...fuori[j]), pt(...dentro[j]), pt(...dentro[i]), G1, G1, G1, G1);
      const angoli = [[-L / 2, 0], [L / 2, 0], [L / 2, P], [-L / 2, P]];
      quad(pt(...angoli[i]), pt(...angoli[j]), pt(...angoli[j], 0.3), pt(...angoli[i], 0.3), GIU, GIU, SU, SU);
    }
    return v;
  }
  function disegnaLinee(dati, view) {
    if (!dati.length) return;
    gl.useProgram(progLinee);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST); // sempre SOPRA, si vede "attraverso" le cose
    gl.uniformMatrix4fv(gl.getUniformLocation(progLinee, "P"), false, view.projectionMatrix);
    gl.uniformMatrix4fv(gl.getUniformLocation(progLinee, "V"), false, view.transform.inverse.matrix);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufLinee);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dati), gl.DYNAMIC_DRAW);
    const ap = gl.getAttribLocation(progLinee, "p"), ac = gl.getAttribLocation(progLinee, "c");
    gl.enableVertexAttribArray(ap); gl.enableVertexAttribArray(ac);
    gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(ac, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.TRIANGLES, 0, dati.length / 7);
    gl.disableVertexAttribArray(ap); gl.disableVertexAttribArray(ac);
  }

  // ── SPEGNIMENTO ORDINATO (prima di session.end): niente camera, 3 fotogrammi vuoti, detect finito, GL sbloccato ──
  let numFrame = 0, chiudendo = null, glVietatoFino = 0, dopoEnd = false; // chiudendo = { vuoti, finito: fn }
  const glPermesso = () => performance.now() >= glVietatoFino;
  function fotogramma(t, frame) {
    if (!sessione) return;
    numFrame++;
    if (chiudendo) {
      // in chiusura: SOLO pulire lo schermo, mai la camera; dopo 3 fotogrammi si smette di chiederne altri
      gl.bindFramebuffer(gl.FRAMEBUFFER, strato3d.framebuffer);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      chiudendo.vuoti++;
      if (chiudendo.vuoti >= 3) { const f = chiudendo.finito; chiudendo.finito = null; if (f) f(); return; }
      sessione.requestAnimationFrame(fotogramma);
      return;
    }
    sessione.requestAnimationFrame(fotogramma);
    if (cambio && cambio.verso === "segnaposto" || leggiCambioAr) { leggiCambioAr = false; cambioRiuscito(); cambio = null; }
    const posa = frame.getViewerPose(spazio);
    tracciato = !!posa && !posa.emulatedPosition;
    gl.bindFramebuffer(gl.FRAMEBUFFER, strato3d.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    fisso(tracciato ? "" : "Tracciamento perso: muovi piano il telefono, inquadra cose con disegni. Pallini grigi, piazzole nascoste.");
    if (!posa) { aggiornaDom(null); aggiornaTesta(); return; }
    const view = posa.views[0];

    // 1. una lettura ogni ~250 ms (solo se il tracciamento è buono)
    if (tracciato && !inLettura && t - ultimaLettura > 250 && view.camera) {
      ultimaLettura = t;
      const lettura = leggiCamera(view);
      gl.bindFramebuffer(gl.FRAMEBUFFER, strato3d.framebuffer);
      if (lettura) {
        inLettura = true;
        const foto = { proiezione: Array.from(view.projectionMatrix), posa: Array.from(view.transform.matrix) };
        analizza(lettura, foto).finally(() => { inLettura = false; });
      }
    }
    // 2. gli hit-test in attesa
    for (let i = attese.length - 1; i >= 0; i--) {
      const a = attese[i];
      a.fotogrammi++;
      const r = a.sorgente ? frame.getHitTestResults(a.sorgente) : [];
      if (r.length || a.fotogrammi > 20 || !a.sorgente) {
        attese.splice(i, 1);
        concludi(a, frame, r[0] || null);
      }
    }
    // 3. i cartelli: posa dell'ancora e pavimento
    const piani = pianiOrizzontali(frame);
    const recinti = {};
    for (const c of Object.values(cartelli)) {
      const pos = posAttuale(c, frame);
      if (c.sorgenteGiu) {
        const r = frame.getHitTestResults(c.sorgenteGiu);
        if (r.length) c.hitGiu = r[0].getPose(spazio).transform.position.y; // resta acceso: il primo colpo può essere un riflesso
      }
      const pav = G.scegliPavimento({ yTelefono: view.transform.position.y, yCartello: pos[1], hitGiu: c.hitGiu, pianiOrizzontali: piani, localFloor: spazioTipo === "local-floor" });
      if (pav.y === null && c.daMappa) { pav.y = c.yPavMappa; pav.fonte = "mappa"; }
      c.yPav = pav.y; c.fontePav = pav.fonte; c.scartati = pav.scartati;
      // la piazzola: solo col muro E col pavimento trovato davvero (mai in aria)
      if (c.n && pav.y !== null) { c.rec = G.creaRecinto(pos, c.n, pav.y, S.L, S.P); recinti[c.numero] = c.rec; } else c.rec = null;
    }
    // 4. disegno: piazzole (nascoste se il tracciamento è perso)
    gl.viewport(0, 0, strato3d.framebufferWidth, strato3d.framebufferHeight);
    if (tracciato) {
      const dati = [];
      for (const c of Object.values(cartelli)) if (c.rec) dati.push(...geometriaRecinto(c.rec, t));
      disegnaLinee(dati, view);
    }
    for (const p of pezzi) posAttuale(p, frame);
    if (tracciato) {
      const senzaPav = Object.values(cartelli).filter((c) => c.n && c.yPav === null).map((c) => c.numero);
      if (capovolta === null) fisso(lettoAlmenoUno ? "Muovi piano il telefono su e giù tenendo il QR inquadrato: sto capendo il verso dell'immagine." : "Inquadra un QR (un cartello o un pezzo).");
      else if (senzaPav.length) fisso(`Inquadra il pavimento: la piazzola ${senzaPav.join(", ")} aspetta di sapere dov'è.`);
      else fisso("");
    }
    aggiornaDom({ view, recinti });
    if (diagnosi) disegnaDiagnosi(view);
    if (Object.keys(recinti).length && t - ultimoSalvataggio > 2000) { ultimoSalvataggio = t; salvaMappa(); }
    aggiornaTesta();
  }

  /** I pallini (DOM, sempre sopra a tutto) messi dove cade il loro punto nello spazio. */
  function aggiornaDom(ctx) {
    const W = window.innerWidth, H = window.innerHeight;
    // i pallini stanno fra la barra in alto e i tasti in basso (mai sotto la barra dei numeri)
    const lim = { alto: $("testa").getBoundingClientRect().bottom, basso: $("barra").getBoundingClientRect().top };
    const stati = new Map();
    const letti = {};
    for (const c of Object.values(cartelli)) if (c.pos) letti[c.numero] = { pos: c.pos, haPiazzola: !!c.rec };
    for (const p of pezzi) {
      const seg = p.pezzo ? p.pezzo.segnaposto : null;
      const recMio = ctx && seg != null ? ctx.recinti[seg] : null;
      const opz = {
        fascia: S.fascia, tracciato: !!ctx && tracciato, profonditaIncerta: p.incerta, motivoIncerta: p.motivoIncerta,
        latoIgnoto: p.latoIgnoto, doppio: p.doppio, versioneNonTorna: p.versioneNonTorna,
        // (W) lato del QR non certo (−15 % / +6 %): il caso peggiore entra nella fascia
        fasciaExtra: p.latoCerto ? 0 : G.erroreLato(p.dist || 0),
      };
      // una piazzola «da confermare» (ARCore non torna con gli angoli del QR) non dà né verdi né rossi
      const dubbi = Object.values(cartelli).filter((c) => c.rec && c.dubbio && G.posizioneNelRecinto(c.rec, p.pos || [0, 0, 0], S.fascia).esito !== "fuori");
      if (dubbi.length && !opz.profonditaIncerta) { opz.profonditaIncerta = true; opz.motivoIncerta = `piazzola ${dubbi[0].numero} da confermare: ${dubbi[0].dubbio}`; }
      let st = G.statoPezzo(seg, p.pos || [0, 0, 0], ctx ? ctx.recinti : {}, opz);
      if (st.stato === "verde") {
        // (N69) al PRIMO verde di una piazzola: la domanda sui vicini
        if (risposte[seg] == null && !domandaAperta) apriDomanda(seg);
        const mancanti = G.viciniMancanti(seg, recMio, letti, D.SEGNAPOSTI, Math.max(S.L, S.P) + S.fascia);
        const vicini = G.viciniDaControllare(risposte[seg], mancanti);
        if (vicini.length) st = G.statoPezzo(seg, p.pos, ctx.recinti, Object.assign({}, opz, { viciniMancanti: vicini }));
        else if (G.tipoVerde(risposte[seg], mancanti) === "dichiarato")
          st = Object.assign({}, st, { dichiarato: true, motivo: `${st.motivo} · ✓ dichiarato (hai risposto NO: nessun altro segnaposto entro 4 m)` });
      }
      stati.set(p, st);
    }
    // serie S senza n=: un colore solo per tutta la serie
    const serie = new Map();
    for (const p of pezzi) if (p.serie) { const k = p.testo; if (!serie.has(k)) serie.set(k, []); serie.get(k).push(stati.get(p).stato); }
    for (const p of pezzi) {
      let st = stati.get(p);
      if (p.serie) {
        const c = G.coloreSerie(serie.get(p.testo));
        const viste = G.testoSerie(serie.get(p.testo).length, null);
        st = c !== st.stato
          ? { stato: c, segno: { verde: "✓", rosso: "!", giallo: "?" }[c] || "", motivo: `serie S senza n=: un colore per tutta la serie · ${viste}` }
          : Object.assign({}, st, { motivo: `${st.motivo} · ${viste}` });
      }
      p.ultimoStato = st.stato;
      if (!ctx || !p.pos) { p.el.style.display = "none"; continue; }
      const pr = G.proiettaSuSchermo(p.pos, ctx.view.transform.inverse.matrix, ctx.view.projectionMatrix, W, H);
      const b = G.aBordo(pr, W, H, 30, lim.alto, lim.basso);
      p.el.style.display = "";
      p.el.classList.toggle("dichiarato", !!st.dichiarato);
      disegnaPallino(p.el, { x: b.x, y: b.y, aBordo: b.aBordo, stato: st.stato, numero: p.pezzo ? p.pezzo.segnaposto : "?", segno: st.segno, scheda: schedaDi(p, st) });
      p.el.classList.toggle("lampo", !!p.lampo && performance.now() - p.lampo < 600);
    }
    for (const c of Object.values(cartelli)) {
      if (!ctx || !c.pos) { c.targa.style.display = "none"; c.el.style.display = "none"; continue; }
      const M = ctx.view.transform.inverse.matrix, Pm = ctx.view.projectionMatrix;
      // il pallino del cartello, sul cartello (giallo se manca il muro)
      const prc = G.proiettaSuSchermo(c.pos, M, Pm, W, H);
      const pc = G.aBordo(prc, W, H, 30, lim.alto, lim.basso);
      c.schermo = { x: prc.x, y: prc.y, dentro: prc.dentro, davanti: prc.davanti, disegnato: [pc.x, pc.y], aBordo: pc.aBordo };
      c.el.style.display = "";
      disegnaPallino(c.el, {
        x: pc.x, y: pc.y, aBordo: pc.aBordo, stato: !tracciato ? "grigio" : c.n ? "cartello" : "giallo", numero: c.numero, segno: c.n ? "" : "?",
        scheda: `<b>SEGNAPOSTO ${c.numero}</b><span>${c.n ? `piazzola ${fmt(S.L)}×${fmt(S.P)} m · pavimento: ${c.fontePav}` : esc(c.versioneNonTorna || "nessun muro dritto: piazzola non disegnata")}</span><i>letto a ${fmt(c.ultimaDist || 0)} m (al massimo ${fmt(c.maxDist || 0)} m)</i>`,
      });
      if (!c.rec || !tracciato) { c.targa.style.display = "none"; continue; }
      const pr = G.proiettaSuSchermo(G.somma(c.rec.centro, [0, 0.35, 0]), M, Pm, W, H);
      c.targa.style.display = pr.dentro ? "" : "none";
      c.targa.style.transform = `translate(${pr.x.toFixed(1)}px, ${pr.y.toFixed(1)}px)`;
    }
  }

  // ───────────────────────── 🔧 DIAGNOSI: cosa vede e cosa calcola ─────────────────────────
  function disegnaDiagnosi(view) {
    const W = window.innerWidth, H = window.innerHeight;
    const css = (ndc) => [((ndc[0] + 1) / 2) * W, ((1 - ndc[1]) / 2) * H];
    const M = view.transform.inverse.matrix, Pm = view.projectionMatrix;
    const scr = (p) => { const r = G.proiettaSuSchermo(p, M, Pm, W, H); return r.davanti ? [r.x, r.y] : null; };
    const svg = [];
    const ul = ultimeLetture;
    if (performance.now() - ul.t < 1500) {
      for (const l of ul.letture) {
        const ipotesi = capovolta === null ? [[false, "#00E5FF", "se dritta"], [true, "#FF3DF2", "se capovolta"]] : [[capovolta, "#00E5FF", "angoli letti"]];
        for (const [cap, col, nome] of ipotesi) {
          const pts = l.angoli.map((a) => css(G.ndcDaPixel(a.x, a.y, ul.w, ul.h, cap)));
          svg.push(`<polygon points="${pts.map((q) => q.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${col}" stroke-width="3"/>`);
          svg.push(`<circle cx="${pts[0][0].toFixed(1)}" cy="${pts[0][1].toFixed(1)}" r="6" fill="${col}"/>`);
          svg.push(`<text x="${pts[0][0].toFixed(1)}" y="${(pts[0][1] - 10).toFixed(1)}" fill="${col}" font-size="13" font-weight="700">${nome}</text>`);
        }
      }
    }
    const righe = [];
    const cp = view.transform.position;
    righe.push(`camera ${risoluzione} · lettura ${versoLettura} · immagine: ${capovolta === null ? "DA DECIDERE" : capovolta ? "capovolta" : "dritta"}` +
      (statoVerso.errori ? ` (moto ${statoVerso.moto.toFixed(2)}, errore dritta ${statoVerso.errori.dritta.toFixed(3)} / capovolta ${statoVerso.errori.capovolta.toFixed(3)})` : ""));
    righe.push(`modo SEGNAPOSTO · mappa: ${mappa ? Object.keys(mappa.segnaposti).join(", ") + (allineata ? " (agganciata)" : " (inquadra un cartello)") : "nessuna"} · cambio Pezzo→AR ${cambioMs.segnaposto ?? "–"} ms · AR→Pezzo ${cambioMs.pezzo ?? "–"} ms`);
    righe.push(`spazio ${spazioTipo} · telefono a y = ${fmt(cp.y)} m · hit-test ${funzioni.hit ? "sì" : "no"} · ancore ${funzioni.ancore ? "sì" : "no"} · piani ${funzioni.piani ? "sì" : "no"}`);
    for (const c of Object.values(cartelli)) {
      if (!c.pos) continue;
      const p = scr(c.pos);
      if (p) svg.push(`<path d="M${p[0] - 14} ${p[1]}h28M${p[0]} ${p[1] - 14}v28" stroke="#fff" stroke-width="3"/><text x="${p[0] + 16}" y="${p[1] - 6}" fill="#fff" font-size="13" font-weight="700">punto 3D ${c.numero}</text>`);
      if (c.yPav !== null && c.yPav !== undefined) {
        const piede = [c.pos[0], c.yPav, c.pos[2]];
        const q = scr(piede);
        if (p && q) svg.push(`<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="#FFC400" stroke-width="2" stroke-dasharray="6 5"/><text x="${q[0] + 8}" y="${q[1] + 16}" fill="#FFC400" font-size="13" font-weight="700">pavimento y=${fmt(c.yPav)}</text>`);
        if (c.n && q) { const r = scr(G.somma(piede, c.n)); if (r) svg.push(`<line x1="${q[0]}" y1="${q[1]}" x2="${r[0]}" y2="${r[1]}" stroke="#FF8A00" stroke-width="4"/><text x="${r[0] + 6}" y="${r[1]}" fill="#FF8A00" font-size="13" font-weight="700">1 m davanti al muro</text>`); }
      }
      righe.push(`CARTELLO ${c.numero}: punto (${c.pos.map((v) => fmt(v)).join("; ")}) · profondità da grandezza ${fmt(c.dQr || 0)} m · da hit-test ${c.dHit == null ? "—" : fmt(c.dHit) + " m"}` +
        (c.orienta ? ` · orientamento dagli angoli: giro ${Math.round(c.orienta.psi)}°, inclinazione ${Math.round(c.orienta.phi)}°, errore ${c.orienta.errore.toFixed(1)} px²${c.orienta.ambiguo ? " (AMBIGUO)" : ""}` : "") +
        ` · muro di ARCore ${c.gradiMuro == null ? "non trovato (va bene: è solo una conferma)" : Math.round(c.gradiMuro) + "° dalla verticale"}` +
        (c.dubbio ? ` · DA CONFERMARE: ${c.dubbio}` : "") +
        (c.scartati && c.scartati.length ? ` · pavimenti scartati: ${c.scartati.map((x) => `y=${fmt(x.y)} (${x.fonte}: ${x.perche})`).join("; ")}` : "") +
        (c.schermo ? ` · a schermo (${Math.round(c.schermo.x)}, ${Math.round(c.schermo.y)})${c.schermo.dentro ? "" : " FUORI"}${c.schermo.aBordo ? " → disegnato sul bordo (" + c.schermo.disegnato.map(Math.round).join(", ") + ")" : ""}` : "") +
        ` · pavimento ${c.yPav == null ? "NON trovato" : "y=" + fmt(c.yPav) + " (" + c.fontePav + ")"}` +
        (c.yPav != null ? ` · cartello ${fmt(c.pos[1] - c.yPav)} m sopra al pavimento` : "") +
        ` · piazzola ${c.rec ? "SÌ" : "no" + (c.motivo ? ": " + c.motivo : "")}`);
    }
    for (const p of pezzi.slice(-4)) righe.push(`${p.codice}: punto (${(p.pos || []).map((v) => fmt(v)).join("; ")}) · grandezza ${fmt(p.dist || 0)} m · hit-test ${p.controllo || "—"} · ${p.ultimoStato}`);
    $("diagSvg").innerHTML = svg.join("");
    $("diagTesto").textContent = righe.join("\n");
  }

  // ═════════════════════════ MODO «PEZZO» (fotocamera NORMALE, senza aggancio) ═════════════════════════
  // In AR la fotocamera è di ARCore a fuoco fisso: i QR piccoli sono sfocati. Qui getUserMedia con la
  // risoluzione più alta che regge e il fuoco continuo, se c'è. VERDE/ROSSO solo se nello STESSO
  // fotogramma si vede anche un cartello della MAPPA e la focale è misurata; se no cobalto (o giallo).
  let flusso = null, traccia = null, torciaAccesa = false, giro2d = null, zoomAttuale = 1;
  let camInfo = { risoluzione: "–", fuoco: "–", zoom: "–" };
  let focale = null; // { f (px, zoom 1), w, h, quando } misurata al cambio di modo
  try { focale = JSON.parse(localStorage.getItem("visione-ar-focale") || "null"); } catch (e) { focale = null; }
  let calibra = null; // { numero, Z, t } dall'ultima lettura del cartello in AR prima del cambio
  let cambio = null; // { verso, t0 } per misurare il tempo di cambio
  let cambioMs = { pezzo: null, segnaposto: null };
  let distMax33 = null; // la distanza più grande a cui si è letto un QR da ~33 mm
  let diagPezzo = "";
  let gravita = null; // { beta, gamma, t } da DeviceOrientationEvent: il «su» del telefono
  window.addEventListener("deviceorientation", (e) => { if (e.beta != null && e.gamma != null) gravita = { beta: e.beta, gamma: e.gamma, t: performance.now() }; });
  function suDellaFotocamera() {
    if (!gravita || performance.now() - gravita.t > 1500) return null;
    const su = G.suDaOrientamento(gravita.beta, gravita.gamma);
    const ang = ((screen.orientation && screen.orientation.angle) || 0) * Math.PI / 180; // in orizzontale: SOSPETTO, provato solo in verticale
    if (!ang) return su;
    return [su[0] * Math.cos(ang) + su[1] * Math.sin(ang), -su[0] * Math.sin(ang) + su[1] * Math.cos(ang), su[2]];
  }
  const tela2d = document.createElement("canvas");
  async function avvia2D(motivo) {
    passo("avvia2D: prima di cambiare classi e pannelli (DOM)");
    modoAttivo = "2d";
    document.body.classList.add("in-2d");
    nascondiInizio();
    aggiornaTastiModo();
    passo("avvia2D: DOM a posto");
    const spiega = mappa ? "Modo PEZZO: fotocamera normale (a fuoco). Verde/rosso solo se si vede anche un cartello. I pezzi letti qui NON hanno il pallino agganciato." : "Modo PEZZO senza mappa dei segnaposti: solo pallini cobalto. (La mappa si fa in modo Segnaposto.)";
    fisso((motivo ? motivo + " " : "") + spiega);
    // PRUDENTE: 1920×1080 al primo colpo (il 4K solo a mano, col tasto 📷 4K), il fuoco dopo, in try/catch
    const voglio = { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } };
    passo("getUserMedia chiesto: " + JSON.stringify(voglio));
    try { flusso = await rischio("getUserMedia", () => navigator.mediaDevices.getUserMedia({ audio: false, video: voglio })); }
    catch (e) {
      fisso((motivo ? motivo + " " : "") + "Non riesco ad aprire la fotocamera: " + e.message + ". Controlla il permesso della fotocamera per questa pagina.");
      return;
    }
    passo("stream ricevuto");
    const v = $("video");
    v.srcObject = flusso;
    try { await v.play(); passo("video play"); } catch (e) { passo("video play ERRORE: " + e.message); }
    traccia = flusso.getVideoTracks()[0];
    const cap = traccia.getCapabilities ? traccia.getCapabilities() : {};
    if (cap.focusMode && cap.focusMode.includes("continuous")) {
      try { await traccia.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); passo("fuoco continuo chiesto"); }
      catch (e) { passo("fuoco continuo ERRORE: " + e.message); }
    }
    const st = traccia.getSettings ? traccia.getSettings() : {};
    camInfo = { risoluzione: `${st.width || "?"}×${st.height || "?"}`, fuoco: st.focusMode || "non detto", zoom: cap.zoom ? `${cap.zoom.min}-${cap.zoom.max}` : "no" };
    zoomAttuale = st.zoom || 1;
    $("tastoTorcia").disabled = !cap.torch;
    $("tastoTorcia").title = cap.torch ? "" : "Questa fotocamera non ha la torcia comandabile";
    $("tastoZoom").hidden = !(cap.zoom && cap.zoom.max >= 2);
    $("tasto4k").hidden = false; $("tasto4k").classList.remove("scelto");
    primoFotogramma2d = false; primoDetect2d = false;
    giro2d = setTimeout(leggi2d, 50);
  }
  let primoFotogramma2d = false, primoDetect2d = false;
  /** 📷 4K a mano: più nitido da lontano, ma più memoria. Se non va, si resta come prima. */
  async function scelta4k() {
    if (!traccia) return;
    const su = !$("tasto4k").classList.contains("scelto");
    const c = su ? { width: { ideal: 3840 }, height: { ideal: 2160 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } };
    passo("applyConstraints " + JSON.stringify(c));
    try {
      await traccia.applyConstraints(c);
      const st = traccia.getSettings();
      camInfo.risoluzione = `${st.width}×${st.height}`;
      $("tasto4k").classList.toggle("scelto", su);
      passo("risoluzione ora " + camInfo.risoluzione);
    } catch (e) { passo("applyConstraints ERRORE: " + e.message); avviso("Il 4K non va su questo telefono: " + e.message, "giallo"); }
  }
  async function zoom() {
    if (!traccia) return;
    const cap = traccia.getCapabilities ? traccia.getCapabilities() : {};
    if (!cap.zoom) return;
    const nuovo = zoomAttuale >= 2 ? Math.max(1, cap.zoom.min) : Math.min(2, cap.zoom.max);
    try { await traccia.applyConstraints({ advanced: [{ zoom: nuovo }] }); zoomAttuale = nuovo; } catch (e) { avviso("Lo zoom non va: " + e.message, "giallo"); }
    $("tastoZoom").textContent = `🔍 ${zoomAttuale}×`;
  }
  /** La focale in pixel per questo video: misurata (scalata per risoluzione e zoom) o stimata. */
  function focaleDi(vw, vh) {
    const lungo = Math.max(vw, vh);
    // vale solo con la stessa forma dell'immagine (un'altra forma è un altro ritaglio del sensore)
    if (focale && focale.f > 0 && Math.abs(vw / vh - focale.w / focale.h) < 0.01) {
      const k = lungo / Math.max(focale.w, focale.h);
      return { f: focale.f * k * zoomAttuale, misurata: true };
    }
    return { f: ((lungo / 2) / Math.tan((35 * Math.PI) / 180)) * zoomAttuale, misurata: false }; // stima: 70° sul lato lungo
  }
  async function leggi2d() {
    if (modoAttivo !== "2d") return;
    const v = $("video");
    const vw = v.videoWidth, vh = v.videoHeight;
    if (vw && vh) {
      if (!primoFotogramma2d) { primoFotogramma2d = true; passo(`primo fotogramma ${vw}×${vh}`); cambioRiuscito(); cambio = null; }
      risoluzione = `${vw}×${vh}`;
      tela2d.width = vw; tela2d.height = vh;
      tela2d.getContext("2d").drawImage(v, 0, 0, vw, vh);
      let ris = [];
      try { ris = await lettore.detect(tela2d); } catch (e) { ris = []; }
      if (modoAttivo !== "2d") return; // fermato mentre leggeva
      if (!primoDetect2d) { primoDetect2d = true; passo("primo detect in Pezzo"); }
      contaGiro();
      const W = window.innerWidth, H = window.innerHeight;
      const k = Math.max(W / vw, H / vh), ox = (W - vw * k) / 2, oy = (H - vh * k) / 2; // object-fit: cover
      const ora = performance.now();
      const letture = G.togliDoppioni(ris.map((r) => ({ testo: r.rawValue, angoli: r.cornerPoints.map((c) => ({ x: c.x, y: c.y })) })))
        .map((l) => ({ ...l, info: D.leggiQr(l.testo) })).filter((l) => l.info.tipo !== "ignora");
      const Lc = D.LATO_CARTELLO_MM / 1000;
      // la focale: misurata al cambio dall'AR (stesso posto, stesso cartello), poi tenuta in memoria
      if (!calibra) { const c = leggiJson("visione-ar-calibra", null); if (c && Date.now() - c.quando < 20000) calibra = c; }
      if (calibra && Date.now() - calibra.quando < 20000) {
        const c = letture.find((l) => l.info.tipo === "segnaposto" && l.info.numero === calibra.numero);
        if (c) {
          const fz = (calibra.Z * G.latoApparentePx(c.angoli)) / Lc / zoomAttuale;
          focale = { f: fz, w: vw, h: vh, quando: new Date().toISOString() };
          try { localStorage.setItem("visione-ar-focale", JSON.stringify(focale)); } catch (e) { /* solo per oggi */ }
          avviso(`Focale della fotocamera misurata col cartello ${calibra.numero}: ${Math.round(fz)} px.`);
          calibra = null; scriviJson("visione-ar-calibra", null);
        }
      }
      const F = focaleDi(vw, vh), cx = vw / 2, cy = vh / 2;
      // il cartello della mappa più grande nell'inquadratura
      const cartelliVisti = letture.filter((l) => l.info.tipo === "segnaposto");
      const rif = cartelliVisti.filter((l) => mappa && mappa.segnaposti[String(l.info.numero)])
        .sort((a, b) => G.latoApparentePx(b.angoli) - G.latoApparentePx(a.angoli))[0];
      let M = null, pc = null, recinti = {}, letti = {}, perchePosa = "";
      const su = suDellaFotocamera();
      if (rif && mappa) {
        if (su) pc = G.posaCartelloConGravita(rif.angoli, F.f, cx, cy, Lc, G.puntoCamera(rif.angoli, F.f, cx, cy, Lc), su);
        else { pc = G.posaQuadrato(rif.angoli, F.f, cx, cy, Lc); if (pc) pc.incertezzaGradi = 30; } // senza gravità: molto incerta
        if (pc && (pc.storto || pc.ambiguo)) { perchePosa = pc.storto ? "cartello storto" : "giro del cartello ambiguo da qui: avvicinati"; pc = null; }
        if (pc) {
          M = G.daCameraAMappa(pc, mappa.segnaposti[String(rif.info.numero)]);
          for (const [kk, vv] of Object.entries(mappa.segnaposti)) {
            recinti[kk] = G.creaRecinto(vv.pos, vv.n, vv.pos[1] - vv.altezza, S.L, S.P);
            letti[kk] = { pos: vv.pos, haPiazzola: true };
          }
        }
      }
      const righe = [`modo PEZZO · camera ${camInfo.risoluzione} (video ${vw}×${vh}) · fuoco ${camInfo.fuoco} · zoom ${zoomAttuale}× (${camInfo.zoom}) · torcia ${$("tastoTorcia").disabled ? "no" : "sì"}`,
        `focale ${Math.round(F.f)} px ${F.misurata ? "MISURATA col cartello" : "STIMATA (70°): verdi e rossi diventano gialli"} · cambio AR→Pezzo ${cambioMs.pezzo ?? "–"} ms · Pezzo→AR ${cambioMs.segnaposto ?? "–"} ms`,
        `mappa: ${mappa ? Object.keys(mappa.segnaposti).join(", ") + " (salvata " + (mappa.salvata || "?").slice(0, 16).replace("T", " ") + ")" : "nessuna"} · QR da 33 mm letto fino a ${distMax33 == null ? "–" : fmt(distMax33) + " m"}`,
        rif ? `cartello ${rif.info.numero} nell'inquadratura: ${pc ? `a ${fmt(G.lunghezza(pc.C))} m, giro ${pc.psi == null ? "?" : Math.round(pc.psi)}° ± ${Math.round(pc.incertezzaGradi)}°, inclinazione ${pc.phi == null ? "?" : Math.round(pc.phi)}°` : perchePosa || "posa non calcolata"} · gravità ${su ? "sì" : "NO (niente DeviceOrientation: tutto più incerto)"}`
          : "nessun cartello della mappa nell'inquadratura: solo cobalto"];
      for (const cs of cartelliVisti) {
        const c = G.centroQr(cs.angoli);
        let carto = cartelli[cs.info.numero];
        if (!carto) carto = cartelli[cs.info.numero] = { numero: cs.info.numero, el: creaPallino(), targa: creaTarga(cs.info.numero), n: null };
        carto.visto2d = ora; carto.targa.style.display = "none";
        disegnaPallino(carto.el, { x: c.x * k + ox, y: c.y * k + oy, stato: "cartello", numero: cs.info.numero, segno: "",
          scheda: `<b>SEGNAPOSTO ${cs.info.numero}</b><span>${mappa && mappa.segnaposti[String(cs.info.numero)] ? "nella mappa" : "non nella mappa: rileggilo in modo Segnaposto"}</span>` });
      }
      const statiSerie = new Map();
      const calcolati = [];
      for (const l of letture.filter((x) => x.info.tipo === "pezzo")) {
        const info = l.info, c = G.centroQr(l.angoli);
        let p = pezzi.find((q) => q.testo === l.testo);
        if (!p) { p = { id: ++progressivo, testo: l.testo, codice: info.codice, pezzo: info.pezzo, serie: info.serie, el: creaPallino() }; pezzi.push(p); }
        p.visto2d = ora;
        const seg = info.pezzo ? info.pezzo.segnaposto : null;
        const latoM = ((info.pezzo && info.pezzo.latoMm) || S.latoIgnoto) / 1000;
        const Xc = G.puntoCamera(l.angoli, F.f, cx, cy, latoM);
        if (Xc && info.pezzo && info.pezzo.latoMm >= 30 && info.pezzo.latoMm <= 34) distMax33 = Math.max(distMax33 || 0, G.lunghezza(Xc));
        let st;
        if (!info.pezzo) st = { stato: "grigio", segno: "?", motivo: "non è nella tabella" };
        else if (!M || !Xc) st = { stato: "cobalto", segno: "", motivo: perchePosa || (mappa ? "inquadra anche un cartello per sapere se è al posto" : "niente mappa dei segnaposti: falla in modo Segnaposto") };
        else {
          const pm = M(Xc);
          const extra = G.erroreModoPezzo(G.lunghezza(Xc) - G.lunghezza(pc.C), G.lunghezza(G.diff(pm, mappa.segnaposti[String(rif.info.numero)].pos)), F.misurata, G.lunghezza(Xc), Xc[2] / G.lunghezza(Xc), pc.incertezzaGradi);
          const opz = { fascia: S.fascia, fasciaExtra: extra, latoIgnoto: !info.pezzo.latoMm, profonditaIncerta: !F.misurata, motivoIncerta: F.misurata ? undefined : "focale non misurata: passa dal modo Segnaposto col cartello inquadrato" };
          st = G.statoPezzo(seg, pm, recinti, opz);
          if (st.stato === "verde") {
            if (risposte[seg] == null && !domandaAperta) apriDomanda(seg);
            const mancanti = G.viciniMancanti(seg, recinti[seg], letti, D.SEGNAPOSTI, Math.max(S.L, S.P) + S.fascia);
            const vicini = G.viciniDaControllare(risposte[seg], mancanti);
            if (vicini.length) st = G.statoPezzo(seg, pm, recinti, Object.assign({}, opz, { viciniMancanti: vicini }));
            else if (G.tipoVerde(risposte[seg], mancanti) === "dichiarato") st = Object.assign({}, st, { dichiarato: true, motivo: st.motivo + " · ✓ dichiarato" });
          }
          const cr = recinti[seg] ? G.coordNelRecinto(recinti[seg], pm) : null;
          righe.push(`${p.codice} → ${seg}: mappa (${pm.map((x) => fmt(x)).join("; ")})${cr ? ` · di lato ${fmt(cr.a)} m, davanti ${fmt(cr.b)} m` : ""} · fascia ${fmt(S.fascia + extra)} m · ${st.stato}`);
        }
        if (info.serie) { if (!statiSerie.has(l.testo)) statiSerie.set(l.testo, []); statiSerie.get(l.testo).push(st.stato); }
        calcolati.push({ p, st, x: c.x * k + ox, y: c.y * k + oy, seg });
      }
      for (const { p, st: st0, x, y, seg } of calcolati) {
        let st = st0;
        if (p.serie) { const col = G.coloreSerie(statiSerie.get(p.testo)); if (col !== st.stato) st = { stato: col, segno: { verde: "✓", rosso: "!", giallo: "?" }[col] || "", motivo: "serie S senza n=: un colore per tutta la serie" }; }
        p.ultimoStato = st.stato;
        p.el.classList.toggle("dichiarato", !!st.dichiarato);
        disegnaPallino(p.el, { x, y, stato: st.stato, numero: seg ?? "?", segno: st.segno, scheda: schedaDi(p, st) });
      }
      for (const q of [...pezzi, ...Object.values(cartelli)]) {
        const via = !q.visto2d || ora - q.visto2d > 1200;
        q.el.style.display = via ? "none" : "";
      }
      diagPezzo = righe.join("\n");
      if (diagnosi) $("diagTesto").textContent = diagPezzo;
      aggiornaTesta();
    }
    giro2d = setTimeout(leggi2d, 120);
  }
  async function torcia() {
    if (!traccia) return;
    torciaAccesa = !torciaAccesa;
    try { await traccia.applyConstraints({ advanced: [{ torch: torciaAccesa }] }); }
    catch (e) { torciaAccesa = false; avviso("La torcia non si accende: " + e.message, "giallo"); }
    $("tastoTorcia").classList.toggle("scelto", torciaAccesa);
  }
  function ferma2D() {
    clearTimeout(giro2d);
    if (flusso) flusso.getTracks().forEach((t) => t.stop());
    const v = $("video"); if (v) { v.pause(); v.srcObject = null; }
    if (flusso) passo("tracce video fermate");
    flusso = null; traccia = null; modoAttivo = null;
    document.body.classList.remove("in-2d");
  }

  // ───────────────────────── i due modi: 📍 Segnaposto (AR) / 🔩 Pezzo (fotocamera normale) ─────────────────────────
  /**
   * Gli oggetti di WebXR (ancore, sorgenti di hit-test) si liberano SOLO a sessione viva, PRIMA di session.end().
   * Prova del Pixel (4 cadute su 4): la prima istruzione dopo l'ultimo passo scritto era sempre svuotaScena(),
   * che chiamava XRAnchor.delete() e XRHitTestSource.cancel() su una sessione già FINITA.
   */
  function liberaOggettiXr() {
    const tutti = [...pezzi.map((p) => ["pezzo " + p.codice, p]), ...Object.values(cartelli).map((c) => ["cartello " + c.numero, c])];
    for (const [nome, o] of tutti) {
      if (window.__guastoXrDopoEnd && o.ancora) { (window.__ancoreTenute = window.__ancoreTenute || []).push(o.ancora); o.ancora = null; continue; } // SOLO prova
      if (o.ancora && o.ancora.delete) { passo(`prima di XRAnchor.delete (${nome})`); try { o.ancora.delete(); } catch (e) { passo("errore: " + e.message); } passo("dopo XRAnchor.delete"); }
      o.ancora = null;
      if (o.sorgenteGiu) { passo(`prima di XRHitTestSource.cancel (${nome})`); try { o.sorgenteGiu.cancel(); } catch (e) { passo("errore: " + e.message); } passo("dopo cancel"); }
      o.sorgenteGiu = null;
    }
    for (const a of attese.splice(0)) if (a.sorgente) { passo("prima di XRHitTestSource.cancel (lettura in attesa)"); try { a.sorgente.cancel(); } catch (e) { passo("errore: " + e.message); } passo("dopo cancel"); }
  }
  /** Svuota la scena. Dopo la fine della sessione: SOLO JavaScript e DOM, MAI oggetti WebXR (si lasciano andare). */
  function svuotaScena() {
    const n = pezzi.length + Object.keys(cartelli).length;
    passo(`svuotaScena: prima di togliere ${n} pallini dal DOM (nessuna chiamata WebXR)`);
    for (const p of pezzi.splice(0)) { p.ancora = null; p.el.remove(); }
    for (const k of Object.keys(cartelli)) {
      const c = cartelli[k];
      c.ancora = null; c.sorgenteGiu = null;
      if (c.targa) c.targa.remove();
      if (c.el) c.el.remove();
      delete cartelli[k];
    }
    attese.length = 0;
    osservazioni.clear();
    allineata = false;
    passo("svuotaScena: fatto");
  }
  function aggiornaTastiModo() {
    $("tastoSegnaposto").classList.toggle("scelto", modoAttivo === "ar");
    $("tastoPezzo").classList.toggle("scelto", modoAttivo === "2d");
    const camOk = typeof XRWebGLBinding !== "undefined" && "getCameraImage" in XRWebGLBinding.prototype;
    $("tastoSegnaposto").disabled = !(arPossibile && camOk);
    $("tastoTorcia").hidden = modoAttivo === "ar";
  }
  async function spegnimentoOrdinato() {
    passo(`spegnimento ordinato: inizio (frame ${numFrame}, detect in corso: ${inLettura ? "sì" : "no"})`);
    // 1. niente più letture della camera, 3 fotogrammi XR solo «pulisci»
    await new Promise((ok) => { chiudendo = { vuoti: 0, finito: ok }; setTimeout(ok, 2000); });
    passo(`3 fotogrammi vuoti passati (frame ${numFrame}); niente più requestAnimationFrame`);
    // 2. il detect in corso deve finire (non si chiude la sessione sotto a una lettura)
    if (inLettura) {
      passo("attendo il detect in corso");
      const t0 = performance.now();
      while (inLettura && performance.now() - t0 < 4000) await new Promise((ok) => setTimeout(ok, 30));
      passo(inLettura ? "detect ancora in corso dopo 4 s: vado avanti" : "detect finito");
    }
    // 3. ancore e sorgenti di hit-test liberate ORA, a sessione viva (dopo 'end' mai più)
    liberaOggettiXr();
    // 4. GL sbloccato e finito
    if (gl && !gl.isContextLost()) {
      passo("prima di bindTexture(null) / bindFramebuffer(null) / gl.finish()");
      try { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.finish(); } catch (e) { passo("ERRORE GL: " + e.message); }
      passo("dopo gl.finish()");
    }
  }
  /** Ordinato + session.end + attesa 'end' (max 3 s) + 1000 ms SENZA GL né camera. */
  async function chiudiSessioneOrdinata() {
    await spegnimentoOrdinato();
    const finita = new Promise((ok) => { fineSessione = ok; });
    passo(`session.end() chiamato (frame ${numFrame})`);
    sessione.end().catch((e) => passo("session.end() errore: " + e.message));
    const esito = await Promise.race([finita.then(() => "end"), new Promise((ok) => setTimeout(() => ok("timeout"), 3000))]);
    if (esito === "timeout") { passo("evento 'end' NON arrivato in 3 s"); fineSessione = null; sessione = null; modoAttivo = null; document.body.classList.remove("in-ar"); }
    chiudendo = null;
    glVietatoFino = performance.now() + 1000;
    await attesa(1000);
  }

  let inCambio = false;
  /** Comincia un cambio: si scrive QUALE strategia, così se Chrome muore la prossima apertura lo sa. */
  function iniziaCambio(verso) {
    const x = S.strategia in STRATEGIE ? S.strategia : "E";
    cambio = { verso, t0: performance.now(), strategia: x };
    scriviJson(CHIAVE_CAMBIO, { verso, strategia: x, t0: Date.now(), aperture: 0 });
    passo(`cambio → ${verso === "pezzo" ? "Pezzo" : "Segnaposto"} con la strategia ${x}`);
    return x;
  }
  /** Il cambio è arrivato in fondo (primo fotogramma / prima sessione): la strategia ha retto. */
  function cambioRiuscito() {
    const c = leggiJson(CHIAVE_CAMBIO, null);
    if (!c) return;
    scriviJson(CHIAVE_CAMBIO, null);
    segnaStrategia(c.strategia, "riuscite");
    passo(`cambio riuscito (strategia ${c.strategia}) in ${Date.now() - c.t0} ms`);
    if (c.verso === "pezzo") cambioMs.pezzo = Date.now() - c.t0; else cambioMs.segnaposto = Date.now() - c.t0;
  }
  async function vaiAPezzo() {
    if (modoAttivo !== "ar" || !sessione || inCambio) return;
    inCambio = true;
    try {
      const x = iniziaCambio("pezzo");
      passo("salvo la mappa");
      salvaMappa();
      const cal = ultimoCartelloVisto && performance.now() - ultimoCartelloVisto.t < 4000 ? { numero: ultimoCartelloVisto.numero, Z: ultimoCartelloVisto.Z, quando: Date.now() } : null;
      scriviJson("visione-ar-calibra", cal); // sopravvive anche alla ricarica
      if (x === "E") { passo("ricarico la pagina CON la sessione AR aperta (niente session.end)"); location.replace(urlConModo("pezzo")); return; }
      if (x === "D") {
        // quella caduta il 13/12, per confronto: end subito, loseContext, 150 ms
        const finita = new Promise((ok) => { fineSessione = ok; });
        passo(`session.end() chiamato (frame ${numFrame})`);
        sessione.end().catch((e) => passo("session.end() errore: " + e.message));
        await Promise.race([finita, new Promise((ok) => setTimeout(ok, 3000))]);
        svuotaScena(); rilasciaGl(); await attesa(150); await avvia2D(""); return;
      }
      const dest = urlConModo("pezzo"); // calcolato PRIMA della fine
      if (x === "G") {
        // G: dopo 'end' NIENTE (né DOM, né overlay, né canvas, né fullscreen): solo la ricarica
        await chiudiSessioneOrdinata();
        passo("G: prima di location.replace (unica istruzione dopo l'attesa)");
        location.replace(dest);
        return;
      }
      await chiudiSessioneOrdinata();
      if (x === "H" || x === "I") {
        if (x === "H") {
          const tela = gl && gl.canvas;
          passo(`H: prima di togliere il canvas WebGL dal DOM (è nel DOM: ${tela && tela.isConnected ? "sì" : "no"})`);
          if (tela && tela.isConnected) tela.remove();
          passo("H: dopo");
        } else {
          passo(`I: prima di exitFullscreen (attivo: ${document.fullscreenElement ? "sì" : "no"})`);
          if (document.fullscreenElement) await document.exitFullscreen().catch((e) => passo("exitFullscreen errore: " + e.message));
          passo("I: dopo");
        }
        await attesa(2000);
        passo(`${x}: sopravvissuto, ora la ricarica`);
        location.replace(dest);
        return;
      }
      passo("dopo l'attesa: prima di togliere la classe in-ar (DOM)");
      document.body.classList.remove("in-ar");
      svuotaScena();
      if (x === "F") {
        passo("prova F: solo uscita, resto sulla pagina iniziale");
        cambioRiuscito(); cambio = null;
        passo("F: prima di mostraInizio (DOM)"); mostraInizio();
        avviso("Prova F riuscita: uscendo dalla realtà aumentata Chrome NON cade. Ora prova la strategia A o E.");
        return;
      }
      if (x === "C") { passo("ricarico la pagina in modo Pezzo"); location.replace(dest); return; }
      if (x === "A") puliziaUnoPerUno();
      else if (x === "B") await attesa(500); // B: niente pulizia (1000 + 500 = 1500 ms)
      passo("prima di avvia2D");
      await avvia2D("");
    } catch (e) {
      passo("ERRORE nel cambio → Pezzo: " + e.message);
      fisso("Il cambio di modo non è riuscito: " + e.message + ". Tocca di nuovo 🔩 Pezzo o Esci.");
    } finally { inCambio = false; }
  }
  function urlConModo(m) { const u = new URL(location.href); u.searchParams.set("modo", m); return u.toString(); }
  /** 🔩 → 📍: si fermano TUTTE le tracce video prima di requestSession (che deve partire dal tocco). */
  function vaiASegnaposto() {
    if (modoAttivo !== "2d" || inCambio) return;
    inCambio = true;
    const x = iniziaCambio("segnaposto");
    passo("fermo la fotocamera normale");
    ferma2D();
    svuotaScena();
    primoDetectAR = false;
    if (["C", "E", "G", "H", "I"].includes(x)) { passo("ricarico la pagina in modo Segnaposto"); location.replace(urlConModo("ar")); return; }
    avviaAR().then(() => avviso("Modo Segnaposto: inquadra UN cartello e ricompaiono tutte le piazzole della mappa. I pezzi letti in modo Pezzo non hanno il pallino agganciato."))
      .catch((e) => { passo("ERRORE requestSession: " + e.message); sessione = null; avvia2D(`La realtà aumentata non riparte (${e.message}).`); })
      .finally(() => { inCambio = false; });
  }

  // ───────────────────────── la MAPPA DEI SEGNAPOSTI (localStorage: privata, niente cloud) ─────────────────────────
  let mappa = null, allineata = false, ultimoSalvataggio = 0, ultimoCartelloVisto = null;
  try { mappa = JSON.parse(localStorage.getItem("visione-ar-mappa") || "null"); } catch (e) { mappa = null; }
  function salvaMappa() {
    const buoni = Object.values(cartelli).filter((c) => c.pos && c.n && c.yPav != null && !c.dubbio);
    if (!buoni.length) return;
    // c'è una mappa e uno di questi cartelli ci sta dentro, ma non ci siamo ancora agganciati: aspetta
    if (mappa && !allineata && buoni.some((c) => mappa.segnaposti[String(c.numero)])) return;
    if (mappa && !allineata) avviso("Mappa NUOVA: i segnaposti della mappa vecchia vanno riletti.", "giallo");
    const nuova = G.creaMappa(buoni, new Date().toISOString());
    // se questa sessione NON si è agganciata alla mappa vecchia, le due non stanno nello stesso spazio: vince la nuova
    if (mappa && allineata) for (const [k, v] of Object.entries(mappa.segnaposti)) if (!nuova.segnaposti[k]) nuova.segnaposti[k] = v;
    mappa = nuova;
    allineata = true;
    try { localStorage.setItem("visione-ar-mappa", JSON.stringify(mappa)); } catch (e) { avviso("La mappa non si salva in questo browser.", "giallo"); }
  }
  /** Un cartello letto in AR: se è nella mappa, rimette tutti gli altri al loro posto. */
  async function dallaMappa(c, frame) {
    if (allineata || !mappa || !mappa.segnaposti[String(c.numero)]) return;
    const mondo = G.mappaInMondo(mappa, c.numero, c.pos, c.n);
    if (!mondo) return;
    const rimessi = [];
    for (const [k, v] of Object.entries(mondo)) {
      if (String(k) === String(c.numero) || (cartelli[k] && !cartelli[k].daMappa)) continue;
      const nuovo = cartelli[k] || (cartelli[k] = { numero: Number(k), targa: creaTarga(k), el: creaPallino() });
      nuovo.daMappa = true; nuovo.n = v.n; nuovo.nLocale = v.n; nuovo.fonteN = "mappa"; nuovo.yPavMappa = v.yPav; nuovo.motivo = "";
      await aggancia(nuovo, v.pos, frame);
      rimessi.push(k);
    }
    allineata = true;
    if (rimessi.length) avviso(`Dalla mappa: ricompaiono le piazzole ${rimessi.join(", ")}.`);
  }

  // ═════════════════════════ AVVIO ═════════════════════════
  let arPossibile = false;
  function nascondiInizio() { $("inizio").hidden = true; $("scena").hidden = false; }
  function mostraInizio() { $("inizio").hidden = false; $("scena").hidden = true; }

  async function controllaSupporto() {
    const righe = [];
    const xr = !!(navigator.xr && navigator.xr.isSessionSupported);
    let ar = false;
    if (xr) { try { ar = await navigator.xr.isSessionSupported("immersive-ar"); } catch (e) { ar = false; } }
    arPossibile = ar;
    righe.push(ar ? ["si", "Realtà aumentata (WebXR immersive-ar): sì"] : ["no", "Questo telefono non ha ARCore (o il browser non fa la realtà aumentata): userò il modo 2D senza aggancio."]);
    const cam = typeof XRWebGLBinding !== "undefined" && "getCameraImage" in XRWebGLBinding.prototype;
    if (ar) righe.push(cam ? ["si", "Fotocamera alla realtà aumentata (camera-access): il browser la conosce"] : ["no", "Questo browser non dà la fotocamera alla realtà aumentata (camera-access): userò il modo 2D."]);
    if (ar && cam) {
      // (X) jsQR solo se serve (in AR, per la versione del QR) e PRIMA della sessione: dopo, niente rete
      try { await caricaScript(JSQR_URL); righe.push(["si", "jsQR 1.4.0 (controllo della versione del QR): caricato"]); }
      catch (e) { righe.push(["no", "jsQR non caricato: i pallini resteranno gialli (versione non verificata)"]); }
    }
    try { await preparaLettore(); righe.push(["si", `Lettore di QR: ${nomeLettore}`]); }
    catch (e) { righe.push(["no", "Lettore di QR assente e riserva non caricata: " + e.message]); }
    $("supporto").innerHTML = righe.map(([c, t]) => `<li class="${c}">${esc(t)}</li>`).join("");
    $("avvia").disabled = !lettore;
    $("avvia").textContent = ar && cam ? "▶ Avvia la realtà aumentata" : "▶ Avvia (modo 2D)";
  }

  async function avvia() {
    if (!lettore) return;
    const camOk = typeof XRWebGLBinding !== "undefined" && "getCameraImage" in XRWebGLBinding.prototype;
    if (arPossibile && camOk) {
      try { nascondiInizio(); await avviaAR(); return; }
      catch (e) {
        sessione = null;
        return avvia2D(`Questo telefono non dà la fotocamera alla realtà aumentata (${e.name || "errore"}: ${e.message}).`);
      }
    }
    return avvia2D(arPossibile ? "Questo browser non dà la fotocamera alla realtà aumentata." : "Questo telefono non ha ARCore (o il browser non fa la realtà aumentata).");
  }
  function esci() {
    passo("Esci");
    if (sessione) { chiudiSessioneOrdinata().then(() => { svuotaScena(); mostraInizio(); }); return; }
    ferma2D(); fisso(""); mostraInizio();
  }

  function tabellaFinti() {
    const righe = D.CODICI.map((c) => { const p = D.PEZZI[c]; return `<tr><td>${c}</td><td>${esc(p.nome)}</td><td>${p.quantita}</td><td><b>${p.segnaposto}</b></td></tr>`; });
    $("tabella").innerHTML = "<tr><th>codice</th><th>nome (finto)</th><th>q.tà</th><th>segnaposto</th></tr>" + righe.join("");
  }

  // dimostrazione degli stati (per vedere i colori senza fotocamera): ar.html?demo=stati
  function demoStati() {
    nascondiInizio();
    modoAttivo = "2d";
    fisso("DIMOSTRAZIONE: i colori dei pallini (dati finti, nessuna fotocamera).");
    const casi = [
      ["cobalto", "", "FINTO0001", "recinto del 53 non ancora inquadrato"], ["verde", "✓", "FINTO0003", "dentro il recinto del 53"],
      ["rosso", "!", "FINTO0005", "è nel recinto del 54, ma va al 53"], ["giallo", "?", "FINTO0007", "sul confine del 53: da confermare"],
      ["grigio", "", "FINTO0002", "tracciamento perso"],
    ];
    casi.forEach(([stato, segno, codice, motivo], i) => {
      const pz = D.PEZZI[codice];
      const p = { codice, pezzo: pz, el: creaPallino() };
      pezzi.push(p); p.ultimoStato = stato;
      disegnaPallino(p.el, { x: 32 + (i % 2) * 196, y: 360 + Math.floor(i / 2) * 150, stato, numero: pz.segnaposto, segno, scheda: schedaDi(p, { motivo }) });
    });
    const c = { numero: 54, el: creaPallino() };
    disegnaPallino(c.el, { x: 32 + 196, y: 360 + 2 * 150, stato: "cartello", numero: 54, segno: "", scheda: "<b>SEGNAPOSTO 54</b><span>piazzola 4×4 m</span>" });
    cartelli[54] = c;
    const t = creaTarga(53); t.style.transform = "translate(206px, 800px)";
    aggiornaTesta();
  }

  // ───────────────────────── collegamenti ─────────────────────────
  window.addEventListener("DOMContentLoaded", () => {
    tabellaFinti();
    collegaCampi();
    cambiaModo(S.modo);
    seguiBatteria();
    $("avvia").addEventListener("click", avvia);
    document.querySelectorAll("[data-modo]").forEach((b) => b.addEventListener("click", () => cambiaModo(b.dataset.modo)));
    $("tastoTorcia").addEventListener("click", torcia);
    $("tastoAzzera").addEventListener("click", azzera);
    $("tastoEsci").addEventListener("click", esci);
    $("tastoPiazzola").addEventListener("click", () => { $("pannello").hidden = !$("pannello").hidden; });
    document.querySelectorAll("[data-risposta]").forEach((b) => b.addEventListener("click", () => rispondi(b.dataset.risposta)));
    $("tastoInverti").addEventListener("click", () => { capovolta = capovolta === null ? true : !capovolta; avviso(`(a mano) immagine ${capovolta ? "capovolta" : "dritta"}`, "giallo"); });
    $("tastoPezzo").addEventListener("click", vaiAPezzo);
    $("tastoSegnaposto").addEventListener("click", vaiASegnaposto);
    $("tastoZoom").addEventListener("click", zoom);
    $("tasto4k").addEventListener("click", scelta4k);
    $("tastoRapporto").addEventListener("click", apriRapporto);
    $("tastoRapporto2").addEventListener("click", apriRapporto);
    mostraScatola();
    mostraStrategie();
    $("tastoDettagli").addEventListener("click", () => cambiaModo(S.modo === "dettagli" ? "solo" : "dettagli"));
    $("tastoDiagnosi").addEventListener("click", () => {
      diagnosi = !diagnosi;
      $("tastoDiagnosi").classList.toggle("scelto", diagnosi);
      $("diagSvg").style.display = diagnosi ? "" : "none";
      $("diagTesto").hidden = !diagnosi;
      if (diagnosi && modoAttivo === "2d") $("diagTesto").textContent = diagPezzo;
    });
    // i tocchi sui tasti non devono diventare "select" della realtà aumentata
    $("scena").addEventListener("beforexrselect", (e) => e.preventDefault());
    if (new URLSearchParams(location.search).get("demo") === "stati") { demoStati(); return; }
    const modoUrl = new URLSearchParams(location.search).get("modo");
    if (modoUrl) { const u = new URL(location.href); u.searchParams.delete("modo"); history.replaceState(null, "", u.toString()); }
    controllaSupporto().then(() => {
      if (modoUrl === "pezzo" && lettore) { passo("avvio diretto in modo Pezzo (dopo la ricarica)"); avvia2D(""); }
      else if (modoUrl === "ar") {
        leggiCambioAr = true;
        $("avvia").textContent = "▶ Torna in 📍 Segnaposto (la mappa è salvata)";
        avviso("Tocca il tasto blu per tornare in realtà aumentata: la realtà aumentata parte solo da un tocco.");
      }
    });
  });
  /** All'avvio: com'è andata l'ultima volta (pulita / caduta e dove), con quale strategia di cambio, e quale si usa adesso. */
  function mostraScatola() {
    const nav = (performance.getEntriesByType && performance.getEntriesByType("navigation")[0]) || {};
    const prec = scatolaPrecedente;
    passo(`pagina aperta (${nav.type || "?"}) ${location.search || ""}`);
    let caduta = null, testo = "";
    const ult = prec && prec.passi && prec.passi.length ? prec.passi[prec.passi.length - 1] : null;
    if (cambioPrecedente) {
      // un cambio era in corso: o continua (strategia C, prima apertura dopo la ricarica) o è caduto
      const continua = ["C", "E", "G", "H", "I"].includes(cambioPrecedente.strategia) && (prec ? prec.finita : true) && !cambioPrecedente.aperture;
      if (continua) { scriviJson(CHIAVE_CAMBIO, Object.assign({}, cambioPrecedente, { aperture: 1 })); passo(`cambio ${cambioPrecedente.strategia}: pagina ricaricata, continuo`); }
      else { caduta = cambioPrecedente.strategia; segnaStrategia(caduta, "cadute"); scriviJson(CHIAVE_CAMBIO, null); passo(`⛔ caduta durante il cambio con la strategia ${caduta}`); }
    }
    if (caduta) {
      const prossima = ORDINE_SICUREZZA.find((x) => !(statStrategie[x] && statStrategie[x].cadute)) || "E";
      S.strategia = prossima; salva();
      testo = `⛔ L'ultima volta Chrome è CADUTO durante il cambio di modo (strategia ${caduta}: ${STRATEGIE[caduta]}).\n`;
      testo += `Ho scelto per adesso la strategia ${prossima}: ${STRATEGIE[prossima]}.\n`;
    }
    if (prec && !prec.finita && ult) testo += `L'ultima volta si è fermata a: «${ult.p}» (ore ${ult.ora}, memoria ${ult.mem}).\n`;
    else if (!caduta) testo += prec ? `L'ultima volta: chiusa pulita (${ult ? ult.p : "?"}).\n` : "Prima apertura su questo telefono.\n";
    testo += `Apertura di adesso: ${nav.type === "reload" ? "RICARICATA" : nav.type || "?"}${location.search.includes("modo=") ? " (ricarica voluta dal cambio di modo)" : nav.type === "reload" ? " (spesso dopo un crash di Chrome)" : ""} · strategia di cambio: ${S.strategia} · memoria del telefono ${navigator.deviceMemory ? navigator.deviceMemory + " GB" : "n.d."}`;
    testo += "\nStrategie (riuscite / ⛔ cadute): " + ORDINE_SICUREZZA.map((k) => { const v = statStrategie[k] || { riuscite: 0, cadute: 0 }; return `${k} ${v.riuscite}/${v.cadute}`; }).join(" · ");
    if (prec && !prec.finita && prec.passi) testo += "\nUltimi passi:\n" + prec.passi.slice(-12).map((x) => `${x.ora} · ${x.p} · ${x.mem}`).join("\n");
    $("scatolaTesto").textContent = testo;
    $("scatola").hidden = false;
    $("scatola").classList.toggle("pulita", !caduta && !(prec && !prec.finita));
    $("scatolaCopia").onclick = () => copia(testo, $("scatolaCopia"));
    $("scatolaChiudi").onclick = () => { $("scatola").hidden = true; };
  }
  function copia(testo, tasto) {
    const ok = () => { if (tasto) tasto.textContent = "Copiato ✓"; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(testo).then(ok, () => { tasto.textContent = "Selezionalo a mano"; });
  }
  // ── 📋 RAPPORTO completo, sempre disponibile ──
  let gpu = "n.d.";
  try { const c = document.createElement("canvas"); const g = c.getContext("webgl"); const e = g && g.getExtension("WEBGL_debug_renderer_info"); if (e) gpu = `${g.getParameter(e.UNMASKED_VENDOR_WEBGL)} · ${g.getParameter(e.UNMASKED_RENDERER_WEBGL)}`; } catch (e) { /* niente */ }
  async function rapporto() {
    let alta = {};
    try { if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) alta = await navigator.userAgentData.getHighEntropyValues(["model", "platformVersion", "fullVersionList"]); } catch (e) { /* niente */ }
    const r = [];
    r.push(`RAPPORTO VISIONE AR · ${new Date().toISOString()} · ${location.href}`);
    r.push(`telefono: ${alta.model || "?"} · Android ${alta.platformVersion || "?"} · ${(alta.fullVersionList || []).map((b) => b.brand + " " + b.version).join(", ") || navigator.userAgent}`);
    r.push(`userAgent: ${navigator.userAgent}`);
    r.push(`GPU: ${gpu} · memoria del telefono ${navigator.deviceMemory || "?"} GB · memoria JS ${memoria()}`);
    r.push(`AR: possibile ${arPossibile} · funzioni ${JSON.stringify(funzioni)} · spazio ${spazioTipo || "–"} · camera AR ${risoluzione}`);
    r.push(`Pezzo: camera ${camInfo.risoluzione} · fuoco ${camInfo.fuoco} · zoom ${camInfo.zoom} · focale ${focale ? Math.round(focale.f) + " px (" + focale.w + "×" + focale.h + ")" : "non misurata"}`);
    r.push(`modo adesso: ${modoAttivo || "inizio"} · cambi ms: ${JSON.stringify(cambioMs)} · strategia ${S.strategia} · esiti: ${JSON.stringify(statStrategie)}`);
    r.push("strategie di cambio (riuscite / cadute):");
    for (const k of ORDINE_SICUREZZA) { const v = statStrategie[k] || { riuscite: 0, cadute: 0 }; r.push(`  ${k}${S.strategia === k ? " ◀ in uso" : ""}: ${v.riuscite} / ${v.cadute} · ${STRATEGIE[k]}`); }
    r.push(`impostazioni: ${JSON.stringify(S)}`);
    r.push(`mappa: ${mappa ? JSON.stringify(mappa) : "nessuna"}`);
    const iEnd = scatola.passi.map((x) => x.p).lastIndexOf(scatola.passi.map((x) => x.p).filter((p) => p.startsWith("evento 'end'")).pop());
    r.push("istruzioni eseguite dopo l'ultimo 'end' di questa pagina:");
    if (iEnd >= 0) for (const x of scatola.passi.slice(iEnd, iEnd + 30)) r.push(`  ${x.ora} · ${x.p}`); else r.push("  (nessun 'end' in questa pagina)");
    const prec = scatolaPrecedente && scatolaPrecedente.passi ? scatolaPrecedente.passi : [];
    const jEnd = prec.map((x) => x.p).lastIndexOf(prec.map((x) => x.p).filter((p) => p.startsWith("evento 'end'")).pop());
    if (jEnd >= 0) { r.push("…e nella pagina precedente (dopo il suo ultimo 'end'):"); for (const x of prec.slice(jEnd, jEnd + 30)) r.push(`  ${x.ora} · ${x.p}`); }
    r.push(`errori (${errori.length}):`); for (const e of errori.slice(-20)) r.push("  " + e);
    r.push(`passi (ultimi ${Math.min(200, scatola.passi.length)}):`); for (const x of scatola.passi.slice(-200)) r.push(`  ${x.ora} · ${x.p} · ${x.mem}`);
    return r.join("\n");
  }
  async function apriRapporto() {
    const t = await rapporto();
    $("rapportoTesto").textContent = t;
    $("rapporto").hidden = false;
    $("rapportoCopia").textContent = "📋 Copia";
    $("rapportoCopia").onclick = () => copia(t, $("rapportoCopia"));
    $("rapportoChiudi").onclick = () => { $("rapporto").hidden = true; };
  }
  function mostraStrategie() {
    const box = $("strategie");
    if (!box) return;
    box.innerHTML = Object.entries(STRATEGIE).map(([k, v]) => {
      const st = statStrategie[k] || { riuscite: 0, cadute: 0 };
      return `<button data-strategia="${k}" class="${S.strategia === k ? "scelto" : ""}">${k}: ${esc(v)}<br><small>riuscite ${st.riuscite} · ⛔ cadute ${st.cadute}</small></button>`;
    }).join("");
    box.querySelectorAll("[data-strategia]").forEach((b) => b.onclick = () => {
      S.strategia = b.dataset.strategia; salva(); passo("strategia scelta a mano: " + S.strategia);
      if (S.strategia === "D") avviso("⚠ La D è quella che ha fatto cadere Chrome il 13/12: usala solo per confronto.", "giallo");
      mostraStrategie();
    });
  }
  window.__visione = { scatola: () => scatola, lettore: () => lettore, glPermesso: () => glPermesso(), numFrame: () => numFrame, pezzi, cartelli, S, verso: () => capovolta, mappa: () => mappa, diag: () => diagPezzo, cambioMs: () => cambioMs, modo: () => modoAttivo, stato: () => ({ modo: modoAttivo, lettore: nomeLettore, pezzi: pezzi.length }) };
})();
