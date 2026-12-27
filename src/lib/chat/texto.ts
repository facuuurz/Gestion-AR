import { Prisma } from "@prisma/client";

const CON_ACENTO = "áéíóúüñ";
const SIN_ACENTO = "aeiouun";

// Palabras que la gente escribe pero que no aparecen en los nombres guardados.
const VACIAS = new Set(["de", "del", "la", "el", "los", "las", "y", "un", "una", "con", "para", "por", "al"]);

export function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/** Recorta lo que cambia entre singular y plural: "lácteos" -> "lacteo", "limones" -> "limon", "lápiz" y "lápices" -> "lapi". */
function raiz(palabra: string): string {
  if (palabra.length > 5 && palabra.endsWith("ces")) return palabra.slice(0, -3);
  if (palabra.length > 4 && /[^aeiou]es$/.test(palabra)) return palabra.slice(0, -2);
  if (palabra.length > 4 && /[sz]$/.test(palabra)) return palabra.slice(0, -1);
  return palabra;
}

export function palabrasClave(texto: string): string[] {
  const palabras = normalizar(texto)
    .split(/[^\p{L}\p{N}.,]+/u) // "coca-cola" son dos palabras
    .map((p) => p.replace(/^[.,]+|[.,]+$/g, ""))
    .filter(Boolean);
  const utiles = palabras.filter((p) => !VACIAS.has(p));
  return (utiles.length ? utiles : palabras).slice(0, 8).map(raiz);
}

/**
 * Cada palabra tiene que aparecer en alguna de las columnas, en cualquier orden y sin
 * importar mayúsculas ni acentos: "coca 500" encuentra "Gaseosa Coca Cola 500ml".
 */
export function condicionDeTexto(texto: string, columnas: Prisma.Sql[]): Prisma.Sql | null {
  const palabras = palabrasClave(texto);
  if (!palabras.length) return null;

  const porPalabra = palabras.map((palabra) => {
    const patron = `%${palabra.replace(/[\\%_]/g, "\\$&")}%`;
    const alternativas = columnas.map(
      (columna) => Prisma.sql`translate(lower(${columna}), ${CON_ACENTO}, ${SIN_ACENTO}) LIKE ${patron}`,
    );
    return Prisma.sql`(${Prisma.join(alternativas, " OR ")})`;
  });
  return Prisma.sql`(${Prisma.join(porPalabra, " AND ")})`;
}
