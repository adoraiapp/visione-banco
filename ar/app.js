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
  const PREDEFINITE = { modo: "solo", L: 4, P: 4, fascia: 0.3, gradi: 3, sogliaProf: 0.25, sogliaUnione: 0.6, latoIgnoto: 31 };
  const S = Object.assign({}, PREDEFINITE);
  try { Object.assign(S, JSON.parse(localStorage.getItem("visione-ar") || "{}")); } catch (e) { /* niente memoria: si usano le predefinite */ }
  const salva = () => { try { localStorage.setItem("visione-ar", JSON.stringify(S)); } catch (e) { /* pazienza */ } };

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
    $("diag").textContent = `${modoAttivo === "ar" ? "AR" : "2D"} · camera ${risoluzione} · ${giriAlSecondo.toFixed(1)} giri/s · batteria ${batteria} · ${nomeLettore}${dc}`;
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
    for (const p of pezzi.splice(0)) { if (p.ancora && p.ancora.delete) try { p.ancora.delete(); } catch (e) { /* già andata */ } p.el.remove(); }
    for (const k of Object.keys(cartelli)) {
      const c = cartelli[k];
      if (c.ancora && c.ancora.delete) try { c.ancora.delete(); } catch (e) { /* già andata */ }
      if (c.sorgenteGiu) try { c.sorgenteGiu.cancel(); } catch (e) { /* già andata */ }
      if (c.targa) c.targa.remove();
      if (c.el) c.el.remove();
      delete cartelli[k];
    }
    for (const k of Object.keys(risposte)) delete risposte[k];
    distanzeCartello.length = 0; domandaAperta = null; $("domanda").hidden = true;
    osservazioni.clear();
    for (const a of attese.splice(0)) if (a.sorgente) try { a.sorgente.cancel(); } catch (e) { /* già andata */ }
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

  async function avviaAR() {
    const scena = $("scena");
    const init = {
      requiredFeatures: ["camera-access", "dom-overlay"],
      optionalFeatures: ["hit-test", "anchors", "plane-detection", "local-floor"],
      domOverlay: { root: scena },
    };
    sessione = await navigator.xr.requestSession("immersive-ar", init);
    const tela = document.createElement("canvas");
    gl = tela.getContext("webgl2", { xrCompatible: true, alpha: true, antialias: true }) || tela.getContext("webgl", { xrCompatible: true, alpha: true });
    if (gl.makeXRCompatible) await gl.makeXRCompatible();
    strato3d = new XRWebGLLayer(sessione, gl);
    sessione.updateRenderState({ baseLayer: strato3d });
    binding = new XRWebGLBinding(sessione, gl);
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
    $("tastoTorcia").disabled = true;
    $("tastoTorcia").title = "In realtà aumentata la fotocamera la gestisce ARCore: niente torcia";
    avviso(`Realtà aumentata avviata (${spazioTipo}${funzioni.hit ? ", hit-test" : ""}${funzioni.ancore ? ", ancore" : ""}${funzioni.piani ? ", piani" : ""}).`);
    sessione.addEventListener("end", () => { modoAttivo = null; sessione = null; document.body.classList.remove("in-ar"); mostraInizio(); });
    sessione.requestAnimationFrame(fotogramma);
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
    if (c && c.n && G.lunghezza(G.diff(c.pos, a.posQr)) <= S.sogliaUnione) return; // già fatto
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
    avviso(`Piazzola ${numero}: ${fmt(S.L)}×${fmt(S.P)} m davanti al cartello${c.dubbio ? " (DA CONFERMARE: " + c.dubbio + ")" : ""}.`, c.dubbio ? "giallo" : "info");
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

  function fotogramma(t, frame) {
    if (!sessione) return;
    sessione.requestAnimationFrame(fotogramma);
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

  // ═════════════════════════ MODO 2D (riserva, senza aggancio) ═════════════════════════
  let flusso = null, traccia = null, torciaAccesa = false, giro2d = null;
  const tela2d = document.createElement("canvas");
  async function avvia2D(motivo) {
    modoAttivo = "2d";
    document.body.classList.add("in-2d");
    nascondiInizio();
    if (motivo) fisso(motivo + " Modo 2D senza aggancio: i pallini stanno sopra il QR solo mentre si vede.");
    else fisso("Modo 2D senza aggancio: i pallini stanno sopra il QR solo mentre si vede.");
    try {
      flusso = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch (e) {
      fisso((motivo ? motivo + " " : "") + "Non riesco ad aprire la fotocamera: " + e.message + ". Controlla il permesso della fotocamera per questa pagina.");
      return;
    }
    const v = $("video");
    v.srcObject = flusso;
    await v.play().catch(() => {});
    traccia = flusso.getVideoTracks()[0];
    const cap = traccia.getCapabilities ? traccia.getCapabilities() : {};
    $("tastoTorcia").disabled = !cap.torch;
    $("tastoTorcia").title = cap.torch ? "" : "Questa fotocamera non ha la torcia comandabile";
    giro2d = setTimeout(leggi2d, 100);
  }
  async function leggi2d() {
    if (modoAttivo !== "2d") return;
    const v = $("video");
    const vw = v.videoWidth, vh = v.videoHeight;
    if (vw && vh) {
      risoluzione = `${vw}×${vh}`;
      tela2d.width = vw; tela2d.height = vh;
      tela2d.getContext("2d").drawImage(v, 0, 0, vw, vh);
      let ris = [];
      try { ris = await lettore.detect(tela2d); } catch (e) { ris = []; }
      contaGiro();
      const W = window.innerWidth, H = window.innerHeight;
      const k = Math.max(W / vw, H / vh), ox = (W - vw * k) / 2, oy = (H - vh * k) / 2; // object-fit: cover
      const ora = performance.now();
      for (const l of G.togliDoppioni(ris.map((r) => ({ testo: r.rawValue, angoli: r.cornerPoints })))) {
        const info = D.leggiQr(l.testo);
        if (info.tipo === "ignora") continue;
        const c = G.centroQr(l.angoli);
        const x = c.x * k + ox, y = c.y * k + oy;
        if (info.tipo === "segnaposto") {
          let cs = cartelli[info.numero];
          if (!cs) cs = cartelli[info.numero] = { numero: info.numero, el: creaPallino(), targa: creaTarga(info.numero), n: null };
          cs.visto2d = ora; cs.targa.style.display = "none";
          disegnaPallino(cs.el, { x, y, stato: "cartello", numero: info.numero, segno: "", scheda: `<b>SEGNAPOSTO ${info.numero}</b><span>la piazzola si vede solo in AR</span>` });
          continue;
        }
        let p = pezzi.find((q) => q.testo === l.testo);
        if (!p) { p = { id: ++progressivo, testo: l.testo, codice: info.codice, pezzo: info.pezzo, serie: info.serie, el: creaPallino() }; pezzi.push(p); }
        p.visto2d = ora;
        // in 2D non c'è lo spazio: niente piazzola, quindi mai verde né rosso
        const st = info.pezzo ? { stato: "cobalto", segno: "", motivo: "da verificare (in 2D la piazzola non c'è)" } : { stato: "grigio", segno: "?", motivo: "non è nella tabella" };
        p.ultimoStato = st.stato;
        disegnaPallino(p.el, { x, y, stato: st.stato, numero: info.pezzo ? info.pezzo.segnaposto : "?", segno: st.segno, scheda: schedaDi(p, st) });
      }
      for (const q of [...pezzi, ...Object.values(cartelli)]) {
        const via = !q.visto2d || ora - q.visto2d > 1200;
        q.el.style.display = via ? "none" : "";
      }
      aggiornaTesta();
    }
    giro2d = setTimeout(leggi2d, 150);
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
    flusso = null; traccia = null; modoAttivo = null;
    document.body.classList.remove("in-2d");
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
    if (sessione) { sessione.end().catch(() => {}); return; }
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
    $("tastoDiagnosi").addEventListener("click", () => {
      diagnosi = !diagnosi;
      $("tastoDiagnosi").classList.toggle("scelto", diagnosi);
      $("diagSvg").style.display = diagnosi ? "" : "none";
      $("diagTesto").hidden = !diagnosi;
    });
    // i tocchi sui tasti non devono diventare "select" della realtà aumentata
    $("scena").addEventListener("beforexrselect", (e) => e.preventDefault());
    if (new URLSearchParams(location.search).get("demo") === "stati") { demoStati(); return; }
    controllaSupporto();
  });
  window.__visione = { pezzi, cartelli, S, verso: () => capovolta, stato: () => ({ modo: modoAttivo, lettore: nomeLettore, pezzi: pezzi.length }) };
})();
