// Tiene i file dell'app nel telefono: Scia si apre anche senza rete.
// ELENCO contiene l'impronta di ogni file e lo scrive costruisci.py.

const ELENCO = {
"app.js": [
"0b8e1e6bd1a1c75d16f25111a16a1a1e70092ffa6a288a0391815d8185059d1b",
0.143
],
"icone/icona-180.png": [
"54ad896f2a6bd6b1ad3aa2ae4266168be826ae81ab2f7b036c2cce8d7bd3f338",
0.058
],
"icone/icona-192.png": [
"daaad1d84b3e0fcb678d965722126ea851af71f0d5192a74a056c91b306b901f",
0.062
],
"icone/icona-512.png": [
"2566a2bd8da010a2680be4134282c0c06d9de52a66f066df2626ff827965ba45",
0.114
],
"index.html": [
"b914442e1303ed5a95f0496c4edbfcd5b6a1b0a75066f897a6466d3f64e8a5e0",
0.016
],
"manifest.webmanifest": [
"0c329e9cc83eb9bd17e7c567dfc8c4aac6e25b4bf026b34e4cab10f4a85900be",
0.004
],
"motore.js": [
"065b278ace8a7b60ef903c5da9d227706f0bcaa9d6d0e082d06ca5b865dec400",
0.041
],
"motore.zip": [
"689bd3b44b7cf23729e2b100d9b80df5d692e77164ff743ba275378586456e89",
0.791
],
"pyodide/pyodide-lock.json": [
"8a70a11baceb44fe9ff4e6100bb7744dc6535f77bd8a064595b087ee2db30e24",
0.001
],
"pyodide/pyodide.asm.mjs": [
"22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972",
9.199
],
"pyodide/pyodide.asm.wasm": [
"e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329",
70.617
],
"pyodide/pyodide.mjs": [
"1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70",
0.131
],
"pyodide/python_stdlib.zip": [
"2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28",
18.729
],
"stile.css": [
"0c8884665aa38b616ca3e8b4a2dae94b5578d3f1baffdf28c1fe3f5b9675e1ab",
0.093
],
"versione.json": [
"2277ab1f440de9eec3426dae54de6500775d7a2c3540f1ecf214fc0e2ba19370",
0.0
]
};
const CACHE = "scia-cacd2cddcb59";
const intero = (nome) => new URL(nome, self.registration.scope).href;

async function impronta(byte) {
  const somma = await crypto.subtle.digest("SHA-256", byte);
  return [...new Uint8Array(somma)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Prende il file dalla versione precedente se è identico, altrimenti dalla rete. */
async function prendi(nome, attesa) {
  const presente = await caches.match(intero(nome));
  if (presente && (await impronta(await presente.clone().arrayBuffer())) === attesa) return presente;
  const risposta = await fetch(`${intero(nome)}?v=${attesa.slice(0, 12)}`, { cache: "no-store" });
  if (!risposta.ok) throw new Error(nome);
  const byte = await risposta.arrayBuffer();
  // Un file cambiato a metà pubblicazione, o rovinato, annulla l'aggiornamento
  if ((await impronta(byte)) !== attesa) throw new Error(nome);
  return new Response(byte, { headers: { "Content-Type": risposta.headers.get("Content-Type") ?? "" } });
}

async function installa() {
  const cache = await caches.open(CACHE);
  const file = Object.entries(ELENCO);
  let fatti = 0;
  await Promise.all(file.map(async ([nome, [attesa, peso]]) => {
    await cache.put(intero(nome), await prendi(nome, attesa));
    fatti += peso;
    for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage({ scaricato: fatti });
  }));
}

self.addEventListener("install", (e) => e.waitUntil(installa()));
self.addEventListener("message", (e) => { if (e.data === "attiva") self.skipWaiting(); });

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const nome of await caches.keys()) if (nome.startsWith("scia-") && nome !== CACHE) await caches.delete(nome);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || !url.href.startsWith(self.registration.scope)) return;
  if (url.search.startsWith("?t=")) return; // il controllo della versione va sempre in rete
  const nome = e.request.mode === "navigate" ? intero("index.html") : url.origin + url.pathname;
  e.respondWith((async () => (await (await caches.open(CACHE)).match(nome)) ?? fetch(e.request))());
});
