import "server-only";
import { headers } from "next/headers";

// Freno a los intentos repetidos (probar contraseñas, pedir recuperaciones en loop).
// Vive en memoria, así que en Vercel es por instancia: frena el abuso simple, no uno distribuido.

const intentos = new Map<string, { cantidad: number; hasta: number }>();

export async function ipDelPedido() {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
}

/** Suma un intento y devuelve los minutos de espera, o 0 si todavía puede seguir. */
export function registrarIntento(clave: string, maximo: number, ventanaMin: number, ahora = Date.now()): number {
  if (intentos.size > 5000) for (const [k, v] of intentos) if (v.hasta < ahora) intentos.delete(k);

  const previo = intentos.get(clave);
  const actual = previo && previo.hasta > ahora ? previo : { cantidad: 0, hasta: ahora + ventanaMin * 60_000 };
  actual.cantidad += 1;
  intentos.set(clave, actual);
  return actual.cantidad > maximo ? Math.ceil((actual.hasta - ahora) / 60_000) : 0;
}

export const olvidarIntentos = (clave: string) => intentos.delete(clave);
