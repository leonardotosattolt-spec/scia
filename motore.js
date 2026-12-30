// Fa girare Python dentro il telefono, separato dalla pagina così lo schermo non si blocca.
// Tiene i dati in un solo file (coach.db) e lo salva dopo ogni modifica.

import { loadPyodide } from "./pyodide/pyodide.mjs";
import { soloUtile } from "./strava.js";

const ARCHIVIO = "/dati/coach.db";
const TESTA = new TextEncoder().encode("SCIA1\n");
const GIRI = 600000; // quante volte si rimescola la password: rende lentissimi i tentativi
const MAX_IMPORTA = 200 * 1024 * 1024;
const MAX_BYTE = 60 * 1024 * 1024; // come in trasloco.py
let py, app, salvato = null;

// --- La memoria del telefono ------------------------------------------------

function memoria(modo, lavoro) {
  return new Promise((bene, male) => {
    const apri = indexedDB.open("scia", 1);
    apri.onupgradeneeded = () => apri.result.createObjectStore("dati");
    apri.onerror = () => male(apri.error);
    apri.onsuccess = () => {
      const db = apri.result;
      const passaggio = db.transaction("dati", modo);
      const richiesta = lavoro(passaggio.objectStore("dati"));
      passaggio.oncomplete = () => { db.close(); bene(richiesta.result); };
      passaggio.onerror = passaggio.onabort = () => { db.close(); male(passaggio.error); };
    };
  });
}

const uguali = (a, b) => a && a.length === b.length && a.every((v, n) => v === b[n]);

/** Salva solo se è cambiato qualcosa. La risposta alla pagina parte dopo il salvataggio. */
let cambiato = false;
async function salva() {
  const byte = py.FS.readFile(ARCHIVIO);
  if (uguali(salvato, byte)) return;
  try {
    await memoria("readwrite", (dati) => dati.put(byte, "archivio"));
  } catch {
    throw new Error("Non riesco a salvare: controlla lo spazio libero sul telefono.");
  }
  salvato = byte;
  cambiato = true;
}

// --- Copie protette da password ---------------------------------------------

async function chiave(password, sale) {
  const materia = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: sale, iterations: GIRI }, materia,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Le copie si comprimono prima di cifrarle, per occupare meno spazio su iCloud. */
async function comprimi(byte) {
  if (typeof CompressionStream === "undefined") return byte; // telefoni vecchi: copia intera
  return new Response(new Blob([byte]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
}

/** Si ferma oltre il limite: un file piccolo potrebbe gonfiarsi fino a riempire la memoria. */
async function espandi(byte) {
  if (byte[0] !== 0x1f || byte[1] !== 0x8b) return byte; // copia fatta prima della compressione
  const pezzi = [];
  let totale = 0;
  try {
    const lettore = new Blob([byte]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    for (let r = await lettore.read(); !r.done; r = await lettore.read()) {
      totale += r.value.length;
      if (totale > MAX_BYTE) { await lettore.cancel(); break; }
      pezzi.push(r.value);
    }
  } catch {
    throw new Error("Questa copia è rovinata, oppure il telefono è troppo vecchio per aprirla.");
  }
  if (totale > MAX_BYTE) throw new Error("Il file è troppo grande per essere una copia di Scia.");
  return new Uint8Array(await new Blob(pezzi).arrayBuffer());
}

/** Formato: SCIA1, 16 byte di sale, 12 di vettore iniziale, poi i dati cifrati e autenticati. */
async function cifra(byte, password) {
  const sale = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrati = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: TESTA }, await chiave(password, sale), await comprimi(byte));
  return new Blob([TESTA, sale, iv, cifrati]).arrayBuffer();
}

async function decifra(contenuto, password) {
  const tutto = new Uint8Array(contenuto), n = TESTA.length;
  if (tutto.length < n + 44 || !uguali(TESTA, tutto.slice(0, n))) {
    throw new Error("Questo file non è una copia di Scia.");
  }
  const sale = tutto.slice(n, n + 16), iv = tutto.slice(n + 16, n + 28);
  let aperto;
  try {
    aperto = new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: TESTA }, await chiave(password, sale), tutto.slice(n + 28)));
  } catch {
    throw new Error("Password sbagliata, oppure file rovinato.");
  }
  return espandi(aperto);
}

// --- Le richieste della pagina ----------------------------------------------

const LAVORI = {
  async avvia() {
    const zip = fetch("motore.zip").then((r) => r.arrayBuffer());
    py = await loadPyodide({ indexURL: new URL("./pyodide/", self.location).href });
    py.unpackArchive(await zip, "zip", { extractDir: "/app" });
    // Da qui in poi niente rete: nemmeno un file malevolo importato può inviare dati
    for (const nome of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "WebTransport"]) {
      try { Object.defineProperty(self, nome, { value: undefined, writable: false, configurable: false }); }
      catch { try { self[nome] = undefined; } catch { /* questo telefono non permette di toglierlo */ } }
    }
    py.FS.mkdirTree("/dati");
    const prima = await memoria("readonly", (dati) => dati.get("archivio"));
    if (prima) py.FS.writeFile(ARCHIVIO, prima);
    app = py.runPython(`
import sys
sys.path.insert(0, "/app")
from coach_ai.telefono import App
App("${ARCHIVIO}")
`);
    await salva();
  },
  async evento({ azione, valore, dati }) {
    const r = JSON.parse(app.evento_json(JSON.stringify({ azione, valore: String(valore ?? ""), dati })));
    await salva();
    return r;
  },
  async importa({ file }) {
    const letti = [];
    let totale = 0;
    for (const f of file) {
      const byte = /\.zip$/i.test(f.name) ? await soloUtile(f) : null;
      totale += byte?.byteLength ?? f.size;
      if (totale > MAX_IMPORTA) throw new Error("Sono più di 200 MB: troppi per il telefono. Importali dal PC.");
      letti.push([f.name, new Uint8Array(byte ?? await f.arrayBuffer())]);
    }
    const elenco = py.toPy(letti);
    try {
      return await conPython(() => py.runPython(
        "import json\nlambda app, file: json.dumps(app.importa_file([(n, bytes(b)) for n, b in file]))",
      )(app, elenco));
    } finally {
      elenco.destroy();
    }
  },
  async esporta({ password }) {
    return cifra(py.FS.readFile(ARCHIVIO), password);
  },
  async ripristina({ byte, password, unisci }) {
    const aperto = await decifra(byte, password);
    return conPython(() => py.runPython(
      `import json\nlambda app, byte: json.dumps(app.${unisci ? "unisci_copia" : "ripristina"}(byte.to_bytes()))`)(app, aperto));
  },
};

async function conPython(lavoro) {
  const r = JSON.parse(lavoro());
  await salva();
  return r;
}

let coda = Promise.resolve();
self.onmessage = ({ data }) => {
  coda = coda.then(async () => {
    cambiato = false;
    try {
      const esito = await LAVORI[data.tipo](data);
      self.postMessage({ id: data.id, esito, cambiato });
    } catch (errore) {
      // Gli errori di Python sono lunghi: alla persona basta l'ultima riga
      const testo = String(errore?.message ?? errore).trim().split("\n").pop();
      self.postMessage({ id: data.id, errore: testo || "Errore sconosciuto." });
    }
  });
};
