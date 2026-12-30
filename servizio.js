// Tiene i file dell'app nel telefono: Scia si apre anche senza rete.
// ELENCO contiene l'impronta di ogni file e lo scrive costruisci.py.

const ELENCO = {
"app.js": [
"6b1dd39eb3294a2056a163911aecce2f2b76abbd603392c4b002426178a64fa8",
0.165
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
"c5bcf2e310ce7c82bbeef73f6181639fe7bde662d08670fbc775ceda97cf1419",
0.054
],
"motore.zip": [
"18e53608499983d833f399abf0265aa8262a8a609d4a2ebf2ab759735639274a",
0.856
],
"pyodide/pyodide-lock.json": [
"8a70a11baceb44fe9ff4e6100bb7744dc6535f77bd8a064595b087ee2db30e24",
0.001
],
"pyodide/pyodide.asm.mjs": [
"22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972",
9.186
],
"pyodide/pyodide.asm.wasm": [
"e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329",
70.518
],
"pyodide/pyodide.mjs": [
"1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70",
0.13
],
"pyodide/python_stdlib.zip": [
"2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28",
18.703
],
"stile.css": [
"d533da337717fc88d8136c20d73f9afe17ff61136389c07aa56a8b66ff537b65",
0.108
],
"strava.js": [
"70aad682d630068b59c35839c3457290a451743283d75807134539e00946fa57",
0.023
],
"versione.json": [
"9eb8c99c93fa1fbe6d64a563f3ac9be8472918b2464b6b59859a68f65a605fbe",
0.0
]
};
const CACHE = "scia-e68d64d56b93";
const intero = (nome) => new URL(nome, self.registration.scope).href;

async function impronta(byte) {
  const somma = await crypto.subtle.digest("SHA-256", byte);
  return [...new Uint8Array(somma)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Nel telefono i file restano compressi: occupano circa la metà. */
async function riponi(byte, tipo) {
  const intera = () => new Response(byte, { headers: { "Content-Type": tipo } });
  if (typeof CompressionStream === "undefined") return intera();
  const flusso = new Blob([byte]).stream().pipeThrough(new CompressionStream("gzip"));
  const stretto = await new Response(flusso).arrayBuffer();
  if (stretto.byteLength > byte.byteLength * 0.9) return intera(); // era già compresso
  return new Response(stretto, { headers: { "Content-Type": tipo, "X-Compresso": "gzip" } });
}

async function riprendi(risposta) {
  if (!risposta?.headers.get("X-Compresso")) return risposta;
  const flusso = risposta.body.pipeThrough(new DecompressionStream("gzip"));
  const byte = await new Response(flusso).arrayBuffer();
  return new Response(byte, { headers: { "Content-Type": risposta.headers.get("Content-Type") } });
}

/** Prende il file dalla versione precedente se è identico, altrimenti dalla rete. */
async function prendi(nome, attesa) {
  const presente = await riprendi(await caches.match(intero(nome)));
  if (presente) {
    const byte = await presente.arrayBuffer();
    if ((await impronta(byte)) === attesa) return riponi(byte, presente.headers.get("Content-Type") ?? "");
  }
  const risposta = await fetch(`${intero(nome)}?v=${attesa.slice(0, 12)}`, { cache: "no-store" });
  if (!risposta.ok) throw new Error(nome);
  const byte = await risposta.arrayBuffer();
  // Un file cambiato a metà pubblicazione, o rovinato, annulla l'aggiornamento
  if ((await impronta(byte)) !== attesa) throw new Error(nome);
  return riponi(byte, risposta.headers.get("Content-Type") ?? "");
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
  e.respondWith((async () => (await riprendi(await (await caches.open(CACHE)).match(nome))) ?? fetch(e.request))());
});
