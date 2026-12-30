// Dall'archivio di Strava prende solo l'elenco e le tracce recenti. Foto, video, messaggi e
// contatti non si leggono nemmeno: così va bene anche un archivio più grande della memoria.

const MAX_TRACCE = 60 * 1024 * 1024; // byte compressi: bastano per centinaia di uscite
const MAX_INDICE = 20 * 1024 * 1024;
const FINE = 0x06054b50, VOCE = 0x02014b50, FILE = 0x04034b50;

const leggi = async (file, da, a) => new DataView(await file.slice(da, a).arrayBuffer());

/** Le voci dell'indice, che nello ZIP sta in fondo. Vuoto se il file non è uno ZIP normale. */
async function indice(file) {
  const coda = await leggi(file, Math.max(0, file.size - 65557), file.size);
  let n = coda.byteLength - 22;
  while (n >= 0 && coda.getUint32(n, true) !== FINE) n--;
  if (n < 0) return [];
  const lungo = coda.getUint32(n + 12, true), inizio = coda.getUint32(n + 16, true);
  if (lungo > MAX_INDICE || inizio + lungo > file.size) return [];
  const tabella = await leggi(file, inizio, inizio + lungo), voci = [];
  for (let i = 0; i + 46 <= tabella.byteLength && tabella.getUint32(i, true) === VOCE;) {
    const nome = tabella.getUint16(i + 28, true);
    const fine = i + 46 + nome + tabella.getUint16(i + 30, true) + tabella.getUint16(i + 32, true);
    if (fine > tabella.byteLength) return [];
    const riga = new Uint8Array(tabella.buffer.slice(i, fine));
    voci.push({
      riga, nome: new TextDecoder().decode(riga.subarray(46, 46 + nome)),
      peso: tabella.getUint32(i + 20, true), posto: tabella.getUint32(i + 42, true),
    });
    i = fine;
  }
  return voci;
}

/** Uno ZIP più piccolo con le sole voci utili, oppure null se non è un archivio di Strava. */
export async function soloUtile(file) {
  const voci = await indice(file);
  const elenco = voci.find((v) => v.nome === "activities.csv");
  if (!elenco) return null;
  const numero = (v) => Number(v.nome.match(/\d+/)?.[0] ?? 0); // più alto, più recente
  const tracce = voci.filter((v) => /^activities\/\d+\.(fit|gpx)(\.gz)?$/i.test(v.nome))
    .sort((a, b) => numero(b) - numero(a));
  const scelte = [elenco];
  let totale = 0;
  for (const v of tracce) {
    if ((totale += v.peso) > MAX_TRACCE) break;
    scelte.push(v);
  }
  const pezzi = [], righe = [];
  let posto = 0;
  for (const v of scelte) {
    const testa = await leggi(file, v.posto, v.posto + 30);
    if (testa.byteLength < 30 || testa.getUint32(0, true) !== FILE) throw new Error("L'archivio di Strava è rovinato: scaricalo di nuovo.");
    const lungo = 30 + testa.getUint16(26, true) + testa.getUint16(28, true) + v.peso;
    pezzi.push(await file.slice(v.posto, v.posto + lungo).arrayBuffer());
    new DataView(v.riga.buffer).setUint32(42, posto, true);
    righe.push(v.riga);
    posto += lungo;
  }
  const fine = new DataView(new ArrayBuffer(22));
  fine.setUint32(0, FINE, true);
  fine.setUint16(8, righe.length, true);
  fine.setUint16(10, righe.length, true);
  fine.setUint32(12, righe.reduce((somma, r) => somma + r.length, 0), true);
  fine.setUint32(16, posto, true);
  return new Blob([...pezzi, ...righe, fine]).arrayBuffer();
}
