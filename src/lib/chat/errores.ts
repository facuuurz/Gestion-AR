import { APICallError, RetryError } from "ai";

export const MENSAJE_DEMORA = "La consulta tardó demasiado. Probá de nuevo o pedí algo más puntual.";
export const MENSAJE_CORTADA = "La respuesta era muy larga y quedó cortada. Pedí algo más puntual.";

/** Traduce un error técnico a algo que el usuario entienda, sin filtrar detalles del servidor. */
export function mensajeDeError(error: unknown): string {
  const causa = RetryError.isInstance(error) ? error.lastError : error;

  if (APICallError.isInstance(causa)) {
    if (causa.statusCode === 429) {
      return "El asistente llegó a su límite de consultas por ahora. Probá de nuevo en un minuto.";
    }
    if (causa.statusCode === 401 || causa.statusCode === 403 || /api key/i.test(causa.message)) {
      return "El asistente está mal configurado: Google rechazó la clave de la IA. Avisale al administrador.";
    }
    if ((causa.statusCode ?? 0) >= 500) {
      return "El servicio de IA está saturado en este momento. Probá de nuevo en unos segundos.";
    }
  }
  if (causa instanceof Error && (causa.name === "TimeoutError" || causa.name === "AbortError")) {
    return MENSAJE_DEMORA;
  }
  return "No pude responder esa consulta. Probá de nuevo.";
}
