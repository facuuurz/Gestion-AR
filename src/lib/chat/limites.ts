import "server-only";

// Freno simple contra abuso: cuida el cupo de Gemini si alguien (o un bug) manda
// pedidos en loop. Vive en memoria, así que en Vercel es por instancia y no global.
const VENTANA_MS = 60_000;
const MAXIMO_POR_VENTANA = 15;

const pedidos = new Map<number, number[]>();

/** Devuelve los segundos que faltan para poder seguir, o 0 si puede ahora. */
export function esperaNecesaria(userId: number, ahora = Date.now()): number {
  const recientes = (pedidos.get(userId) ?? []).filter((t) => ahora - t < VENTANA_MS);
  if (recientes.length >= MAXIMO_POR_VENTANA) {
    pedidos.set(userId, recientes);
    return Math.ceil((VENTANA_MS - (ahora - recientes[0])) / 1000);
  }
  recientes.push(ahora);
  pedidos.set(userId, recientes);
  return 0;
}
