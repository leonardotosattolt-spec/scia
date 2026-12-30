// La pagina di Scia: mostra l'HTML preparato da Python e gli manda i tocchi.
// Qui non ci sono calcoli né dati: stanno in motore.js, che gira a parte e non ha rete.
// Le uniche richieste verso l'esterno partono da chiama(), qui sotto.

const $ = (cosa) => document.querySelector(cosa);
const pagina = $("#pagina"), foglio = $("#foglio"), dentroFoglio = $("#foglio > div");
const SCHEDE = [["oggi", "Oggi"], ["settimana", "Settimana"], ["coach", "Coach"],
  ["attivita", "Attività"], ["altro", "Altro"]];
const DISEGNI = {
  oggi: "M4 8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3zM4 10h16M8 3v4M16 3v4",
  settimana: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  coach: "M5 21V4M5 5h13l-2.5 4 2.5 4H5",
  attivita: "M3 12h4l3-8 4 16 3-8h4",
  altro: "M5 12h.01M12 12h.01M19 12h.01",
};

// Un altro sito potrebbe mostrare Scia dentro la sua pagina per far toccare al posto tuo
if (window.top !== window.self) {
  document.documentElement.remove();
  throw new Error("Scia non si apre dentro altre pagine");
}

// --- Parlare con Python -----------------------------------------------------

let motore, prossimo = 1, occupato = false;
const attese = new Map();

function chiedi(tipo, altro = {}, trasferisci = []) {
  return new Promise((bene, male) => {
    const id = prossimo++;
    attese.set(id, { bene, male });
    motore.postMessage({ id, tipo, ...altro }, trasferisci);
  });
}

function accendiMotore() {
  motore = new Worker("motore.js", { type: "module" });
  motore.onmessage = ({ data }) => {
    const attesa = attese.get(data.id);
    attese.delete(data.id);
    if (data.errore) attesa?.male(new Error(data.errore));
    else attesa?.bene(data.esito);
    if (data.cambiato) programmaInvio();
  };
  motore.onerror = () => {
    for (const { male } of attese.values()) male(new Error("Il motore dell'app si è fermato."));
    attese.clear();
  };
}

/** Una richiesta alla volta: un doppio tocco non deve salvare due volte. */
async function esegui(lavoro, modulo) {
  if (occupato) return;
  occupato = true;
  const lento = setTimeout(() => { $("#attesa").hidden = false; }, 250);
  try {
    applica(await conRete(lavoro), modulo);
  } catch (errore) {
    if (modulo) mostraErrore(modulo, errore.message);
    else avvisa(errore.message);
  } finally {
    clearTimeout(lento);
    $("#attesa").hidden = true;
    occupato = false;
  }
}

const evento = (azione, valore = "", dati = null) => chiedi("evento", { azione, valore, dati });

// --- Il servizio per gli allenatori -----------------------------------------

// Python prepara le richieste, la pagina le manda: solo a questo indirizzo e solo queste
const SERVIZIO = "https://scia-allenatori.scia-app.workers.dev";
const RICHIESTE = new Set([
  "POST /api/inviti/anteprima", "POST /api/inviti/accetta", "GET /api/condivisione",
  "PUT /api/condivisione/riepilogo", "PUT /api/condivisione/consensi", "DELETE /api/condivisione",
]);

/** Restituisce { stato, dati }. Stato 0 vuol dire che non c'è stata risposta. */
async function chiama({ metodo, percorso, corpo, chiave }) {
  if (!RICHIESTE.has(`${metodo} ${percorso}`)) throw new Error("Richiesta non prevista.");
  const headers = {};
  if (chiave) headers.Authorization = `Bearer ${chiave}`;
  if (corpo) headers["Content-Type"] = "application/json";
  try {
    const r = await fetch(SERVIZIO + percorso, {
      method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined,
      credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(20000),
    });
    return { stato: r.status, dati: await r.json().catch(() => null) };
  } catch {
    return { stato: 0, dati: null };
  }
}

/** Una operazione di rete alla volta: un invio vecchio non deve arrivare dopo uno nuovo. */
let fila = Promise.resolve();
function inFila(lavoro) {
  const turno = fila.then(lavoro);
  fila = turno.catch(() => {});
  return turno;
}

/** Se Python chiede una chiamata la esegue e gli porta la risposta, finché serve. */
async function conRete(lavoro) {
  const r = await lavoro();
  return r?.rete ? inFila(() => segui(r)) : r;
}

async function segui(r) {
  for (let n = 0; r?.rete && n < 4; n++) r = await evento(r.rete.poi, "", await chiama(r.rete));
  return r;
}

/** Aggiorna l'allenatore qualche secondo dopo l'ultima modifica, senza fermare chi usa l'app. */
let invioAtteso, pronta = false;
function programmaInvio() {
  if (!pronta) return;
  clearTimeout(invioAtteso);
  invioAtteso = setTimeout(() => inFila(async () => {
    const r = await segui(await evento("invio_sfondo"));
    if (r?.messaggio) applica(r);
  }).catch(() => {}), 4000);
}
addEventListener("online", programmaInvio);

/** Il codice sta dopo il cancelletto, che non arriva al server. Si toglie subito dall'indirizzo. */
function leggiInvito() {
  const codice = /^#invito=(inv_[\w-]{43})$/.exec(location.hash)?.[1] ?? "";
  if (location.hash) history.replaceState(null, "", location.pathname);
  return codice;
}
let codiceInvito = leggiInvito();
addEventListener("hashchange", () => {
  const codice = leggiInvito();
  if (codice && pronta) esegui(() => evento("invito", codice));
  else codiceInvito = codice || codiceInvito;
});

// --- Mostrare le risposte ---------------------------------------------------

function mostraErrore(modulo, testo) {
  const posto = modulo.querySelector(".errore");
  if (!posto) return avvisa(testo);
  posto.textContent = testo;
  posto.hidden = false;
  posto.scrollIntoView({ block: "center", behavior: "smooth" });
}

let spegni;
function avvisa(testo) {
  const posto = $("#messaggio");
  posto.textContent = testo;
  posto.hidden = false;
  // Un messaggio dentro un dialogo aperto resterebbe coperto
  (foglio.open ? foglio : document.body).append(posto);
  clearTimeout(spegni);
  spegni = setTimeout(() => { posto.hidden = true; }, 4000);
}

function applica(r, modulo) {
  if (!r) return;
  if (r.errore) return modulo ? mostraErrore(modulo, r.errore) : avvisa(r.errore);
  if (r.pagina !== undefined) {
    const attivo = document.activeElement;
    const nome = pagina.contains(attivo) && attivo.name;
    const valore = attivo?.value, tipo = attivo?.type;
    pagina.innerHTML = r.pagina; // Python ha già reso innocui tutti i testi, vedi pezzi.py
    preparaCursori(pagina);
    if (nome) {
      [...pagina.querySelectorAll("[name]")]
        .find((e) => e.name === nome && (!["checkbox", "radio"].includes(tipo) || e.value === valore))
        ?.focus({ preventScroll: true });
    }
    $("nav").hidden = !r.scheda;
    for (const b of document.querySelectorAll("nav button")) {
      if (b.dataset.v === r.scheda) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
    for (const s of pagina.querySelectorAll(".segmenti [aria-pressed=true]")) {
      s.parentElement.scrollLeft = s.offsetLeft - s.parentElement.offsetLeft - 60;
    }
  }
  if (r.chiudi && foglio.open) foglio.close();
  if (r.foglio !== undefined) {
    dentroFoglio.innerHTML = r.foglio;
    preparaCursori(dentroFoglio);
    if (!foglio.open) foglio.showModal();
    foglio.scrollTop = 0;
  }
  if (r.su) scrollTo(0, 0);
  if (r.giu) scrollTo(0, document.body.scrollHeight);
  if (r.messaggio) avvisa(r.messaggio);
  else $("#messaggio").hidden = true;
}

// --- Tocchi e moduli --------------------------------------------------------

function campi(modulo) {
  const dati = {};
  for (const [nome, valore] of new FormData(modulo)) {
    if (typeof valore !== "string") continue;
    if (nome.endsWith("[]")) (dati[nome.slice(0, -2)] ??= []).push(valore);
    else dati[nome] = valore;
  }
  return dati;
}

document.addEventListener("click", (e) => {
  const tasto = e.target.closest("[data-a]");
  if (!tasto) return;
  const { a, v } = tasto.dataset;
  if (a === "chiudi") return foglio.close();
  esegui(() => evento(a, v));
});

document.addEventListener("change", (e) => {
  const { cambia, file } = e.target.dataset;
  if (cambia) esegui(() => evento(cambia, "", campi(e.target.form)), e.target.form);
  if (file === "importa" && e.target.files.length) importa(e.target);
  if (file === "copia") {
    e.target.parentElement.firstChild.textContent = e.target.files[0]?.name ?? "Scegli il file .scia";
  }
});

document.addEventListener("submit", (e) => {
  e.preventDefault();
  const modulo = e.target, azione = modulo.dataset.modulo, dati = campi(modulo);
  const errore = modulo.querySelector(".errore");
  if (errore) errore.hidden = true;
  if (azione === "decifra" || azione === "decifra_unisci") {
    return ripristina(modulo, dati.password, azione === "decifra_unisci");
  }
  esegui(async () => {
    const r = await evento(azione, "", dati);
    if (r.cifra) {
      const byte = await chiedi("esporta", { password: dati.password });
      modulo.reset();
      consegna(byte);
    }
    return r;
  }, modulo).then(() => {
    if (azione === "inizio_fisico") return esegui(() => evento("invito_dopo"));
  });
});

// Toccare fuori dal foglio lo chiude
foglio.addEventListener("click", (e) => { if (e.target === foglio) foglio.close(); });
foglio.addEventListener("close", () => {
  dentroFoglio.replaceChildren(); // non lascia password scritte nella pagina
  document.body.append($("#messaggio"));
});

// --- Cursori da 1 a 10 -------------------------------------------------------

/** Mette il pallino al suo posto. valore null: non si è ancora scelto, e il campo non si manda. */
function mettiCursore(cursore, valore) {
  const campo = cursore.querySelector("input");
  campo.value = valore ?? 1;
  if (valore) campo.name = cursore.dataset.cursore;
  else campo.removeAttribute("name");
  campo.setAttribute("aria-valuetext", valore ? `${valore} su 10` : "non indicato");
  cursore.querySelector("output").textContent = valore ? `${valore} su 10` : "";
  cursore.classList.toggle("scelto", Boolean(valore));
  cursore.style.setProperty("--p", (valore ?? 1) - 1);
}

/** Fine si accende con almeno una risposta, o quando si svuota un controllo già salvato. */
function accendiFine(modulo) {
  if (!modulo.matches("[data-cursori]")) return; // gli altri moduli hanno il loro pulsante
  modulo.querySelector("button.primario").disabled =
    !(modulo.dataset.cursori || modulo.querySelector(".scelto, input[type=checkbox]:checked"));
}

function preparaCursori(dentro) {
  for (const cursore of dentro.querySelectorAll("[data-cursore]")) {
    const pista = cursore.querySelector(".pista"), campo = cursore.querySelector("input");
    const scelto = () => (campo.name ? Number(campo.value) : null);
    let prima = null, premuto = false;
    const segui = (e) => {
      const r = pista.getBoundingClientRect();
      const passo = Math.round(((e.clientX - r.left - 26) / (r.width - 52)) * 9);
      mettiCursore(cursore, 1 + Math.min(9, Math.max(0, passo)));
    };
    pista.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || e.button) return;
      prima = scelto();
      premuto = true;
      pista.setPointerCapture(e.pointerId);
      segui(e);
    });
    pista.addEventListener("pointermove", (e) => { if (premuto && e.isPrimary) segui(e); });
    pista.addEventListener("pointerup", (e) => {
      if (!e.isPrimary) return;
      premuto = false;
      accendiFine(cursore.closest("form"));
    });
    // Il dito stava scorrendo la pagina: la risposta torna com'era
    pista.addEventListener("pointercancel", () => {
      if (premuto) mettiCursore(cursore, prima);
      premuto = false;
    });
    // Tastiera e lettore dello schermo
    campo.addEventListener("input", () => {
      mettiCursore(cursore, Number(campo.value));
      accendiFine(cursore.closest("form"));
    });
    campo.addEventListener("keydown", (e) => {
      if (scelto() || !["ArrowLeft", "ArrowDown", "Home", " "].includes(e.key)) return;
      e.preventDefault(); // da vuoto, questi tasti scelgono 1
      mettiCursore(cursore, 1);
      accendiFine(cursore.closest("form"));
    });
    cursore.querySelector("[data-togli]").addEventListener("click", () => mettiCursore(cursore, null));
    mettiCursore(cursore, Number(cursore.dataset.valore) || null);
  }
  for (const modulo of dentro.querySelectorAll("[data-cursori]")) {
    modulo.addEventListener("change", () => accendiFine(modulo));
    modulo.querySelector("[data-svuota]").addEventListener("click", () => {
      for (const c of modulo.querySelectorAll("[data-cursore]")) mettiCursore(c, null);
      for (const c of modulo.querySelectorAll("input[type=checkbox]")) c.checked = false;
      accendiFine(modulo);
    });
    accendiFine(modulo);
  }
}

// --- File -------------------------------------------------------------------

const MAX_MB = 200;

function importa(campo) {
  const file = [...campo.files];
  if (file.reduce((somma, f) => somma + f.size, 0) > MAX_MB * 1024 * 1024) {
    return avvisa(`Sono più di ${MAX_MB} MB: troppi per il telefono. Importali dal PC.`);
  }
  esegui(async () => {
    const letti = await Promise.all(file.map(async (f) => ({ nome: f.name, byte: await f.arrayBuffer() })));
    return chiedi("importa", { file: letti }, letti.map((f) => f.byte));
  });
}

function ripristina(modulo, password, unisci) {
  const file = modulo.querySelector("input[type=file]").files[0];
  if (!file) return mostraErrore(modulo, "Scegli il file della copia.");
  if (file.size > 60 * 1024 * 1024) return mostraErrore(modulo, "Il file è troppo grande per essere una copia di Scia.");
  esegui(async () => {
    const byte = await file.arrayBuffer();
    return chiedi("ripristina", { byte, password, unisci }, [byte]);
  }, modulo);
}

/** Il file è già pronto quando si tocca il pulsante: il telefono lo pretende per condividere. */
function consegna(byte) {
  const oggi = new Date().toLocaleDateString("sv"); // anno-mese-giorno
  const file = new File([byte], `scia-${oggi}.scia`, { type: "application/octet-stream" });
  const titolo = document.createElement("h1"), nota = document.createElement("p");
  const salva = document.createElement("button");
  titolo.textContent = "Copia pronta";
  nota.className = "nota";
  nota.textContent = "Scegli dove salvarla, per esempio in File. Senza password non si apre: conservala a parte.";
  salva.className = "primario";
  salva.textContent = "Salva il file";
  salva.onclick = async () => {
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== "AbortError") avvisa("Non riesco a salvare il file."); }
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  };
  dentroFoglio.replaceChildren(titolo, nota, salva);
  foglio.showModal();
}

// --- Aggiornamenti ----------------------------------------------------------

let registrazione, versione = "";

/** Legge il numero pubblicato online. Senza rete non succede niente. */
async function cercaAggiornamento() {
  if (!registrazione || document.visibilityState !== "visible") return;
  try {
    const r = await fetch(`versione.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const nuova = await r.json();
    if (!/^[\w.-]{1,20}$/.test(nuova.versione) || !/^[0-9a-f]{12}$/.test(nuova.impronta)) return;
    if (nuova.impronta === window.sciaImpronta) return;
    $("#nuova span").textContent = `È pronta la versione ${nuova.versione}`;
    $("#nuova").hidden = false;
  } catch { /* senza rete */ }
}

async function aggiorna() {
  const tasto = $("#nuova button");
  tasto.disabled = true;
  tasto.textContent = "Scarico…";
  try {
    // I dati sono già salvati dopo ogni azione: qui cambiano solo i file dell'app
    await registrazione.update();
    const nuovo = registrazione.installing ?? registrazione.waiting;
    if (!nuovo) throw new Error();
    await new Promise((bene, male) => {
      const guarda = () => {
        if (nuovo.state === "installed") bene();
        if (nuovo.state === "redundant") male(new Error());
      };
      nuovo.addEventListener("statechange", guarda);
      guarda();
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
    nuovo.postMessage("attiva");
  } catch {
    tasto.disabled = false;
    tasto.textContent = "Aggiorna";
    avvisa("La versione nuova non è ancora disponibile del tutto. Riprova tra qualche minuto.");
  }
}
$("#nuova button").onclick = aggiorna;

/** Mette i file dell'app nella memoria del telefono, così si apre anche senza rete. */
async function installaFile() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", ({ data }) => {
    if (typeof data?.scaricato !== "number") return;
    $("#scarico").hidden = false;
    $("#scarico").value = data.scaricato;
    $("#stato").textContent = "Scarico l'app, solo la prima volta…";
  });
  registrazione = await navigator.serviceWorker.register("servizio.js", { updateViaCache: "none" });
  if (navigator.serviceWorker.controller) return;
  await new Promise((bene) => {
    navigator.serviceWorker.addEventListener("controllerchange", bene, { once: true });
    const nuovo = registrazione.installing;
    // Se qualcosa va storto si continua dalla rete, senza bloccare l'app
    nuovo?.addEventListener("statechange", () => { if (nuovo.state === "redundant") bene(); });
    if (!nuovo && registrazione.active) bene();
  });
}

// --- Avvio ------------------------------------------------------------------

const installata = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const android = /Android/.test(navigator.userAgent);
let invito;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); invito = e; });

/** Nel browser di un telefono prima si installa: su iPhone l'app ha una memoria a parte. */
function invitaAInstallare() {
  return new Promise((continua) => {
    const passi = apple
      ? ["Tocca Condividi, il quadrato con la freccia verso l'alto. Se non lo vedi, tocca prima i tre puntini.",
        "Scorri e scegli Aggiungi alla schermata Home.",
        "Lascia acceso Apri come app web, se compare, e tocca Aggiungi.",
        "Chiudi il browser e apri Scia dalla nuova icona."]
      : ["Apri il menu del browser, i tre puntini in alto.",
        "Scegli Aggiungi a schermata Home, poi Installa.",
        "Apri Scia dalla nuova icona."];
    const crea = (tag, testo, classe = "") => Object.assign(document.createElement(tag), { textContent: testo, className: classe });
    const elenco = document.createElement("ol");
    elenco.append(...passi.map((t) => crea("li", t)));
    const riquadro = crea("div", "", "scheda passi");
    riquadro.append(elenco);
    const oppure = crea("button", "Continua nel browser", "testo");
    oppure.onclick = continua;
    pagina.replaceChildren(crea("h1", "Installa Scia"),
      crea("p", "Bastano pochi secondi e non serve lo store.", "sotto"), riquadro);
    if (!apple) {
      const subito = crea("button", "Installa", "primario");
      subito.onclick = () => (invito ? invito.prompt() : avvisa("Usa il menu del browser, come scritto sopra."));
      pagina.append(subito);
    }
    if (codiceInvito) {
      const copia = crea("button", "Copia l'invito");
      copia.onclick = async () => {
        try { await navigator.clipboard.writeText(codiceInvito); avvisa("Invito copiato."); }
        catch { avvisa("Copia non riuscita: copia il link dal messaggio dell'allenatore."); }
      };
      riquadro.before(crea("p", "Hai aperto l'invito di un allenatore. Copialo adesso: dentro l'app installata "
        + "lo incolli in Altro, Allenatore.", "avviso"), copia);
    }
    pagina.append(oppure, crea("p", "Nel browser i dati restano separati da quelli dell'app installata.", "nota"));
    $("#avvio").hidden = true;
    $("header").hidden = false;
  });
}

async function avvia() {
  for (const [nome, testo] of SCHEDE) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.a = "vai";
    b.dataset.v = nome;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const segno = document.createElementNS("http://www.w3.org/2000/svg", "path");
    segno.setAttribute("d", DISEGNI[nome]);
    svg.append(segno);
    b.append(svg, testo);
    $("nav").append(b);
  }
  const locale = await (await fetch("versione.json")).json().catch(() => ({}));
  versione = locale.versione ?? "";
  $("#versione").textContent = `v${versione}`;

  if ((apple || android) && !installata) {
    await invitaAInstallare();
    pagina.replaceChildren();
    $("#avvio").hidden = false;
    $("header").hidden = true;
  }
  // Due finestre aperte si sovrascriverebbero i dati a vicenda: lavora solo la prima
  if (navigator.locks) {
    const prova = () => new Promise((bene) => {
      navigator.locks.request("scia", { ifAvailable: true }, (blocco) => {
        bene(Boolean(blocco));
        return blocco ? new Promise(() => {}) : undefined;
      });
    });
    // Dopo un aggiornamento la pagina vecchia può metterci un attimo a lasciare il posto
    let libera = await prova();
    for (let n = 0; n < 8 && !libera; n++) {
      await new Promise((bene) => setTimeout(bene, 300));
      libera = await prova();
    }
    if (!libera) throw new Error("Scia è già aperta in un'altra finestra. Chiudi quella e riapri questa.");
  }
  await installaFile().catch(() => {});
  window.sciaImpronta = (await (await fetch("versione.json")).json()).impronta;
  cercaAggiornamento();
  setInterval(cercaAggiornamento, 15 * 60 * 1000);
  $("#scarico").hidden = true;
  $("#stato").textContent = "Preparo gli allenamenti…";
  navigator.storage?.persist?.(); // chiede al telefono di non cancellare i dati per fare spazio
  accendiMotore();
  await chiedi("avvia");
  applica(await evento("apri"));
  $("#avvio").hidden = true;
  $("header").hidden = false;
  pronta = true;
  programmaInvio();
  if (codiceInvito) esegui(() => evento("invito", codiceInvito));
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !$("#avvio").hidden || !motore) return;
  cercaAggiornamento();
  programmaInvio();
  // Se è cambiato il giorno la schermata va rifatta, ma non mentre si scrive
  if (!foglio.open && !pagina.contains(document.activeElement)) esegui(() => evento("apri", "ritorno"));
});

avvia().catch((errore) => {
  $("#avvio").hidden = false;
  $("#scarico").hidden = true;
  $("#stato").textContent = errore.message;
});
