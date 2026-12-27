import "server-only";
import { google } from "@ai-sdk/google";
import { APICallError, wrapLanguageModel } from "ai";
import { logger } from "@/lib/logger";

// Se pueden cambiar desde las variables de entorno sin tocar el código.
// Lista de modelos vigentes: https://ai.google.dev/gemini-api/docs/models
const PRINCIPAL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const RESPALDO = process.env.GEMINI_MODEL_RESPALDO || "gemini-3.8-flash";

/** Cuánto se espera a que el principal empiece a contestar antes de probar con el otro. */
const ESPERA_PRINCIPAL_MS = 12_000;

/** Sin cupo, saturado, sin conexión o dado de baja: con otro modelo la misma consulta puede andar. */
const convieneRespaldo = (error: unknown) =>
  APICallError.isInstance(error) && (error.isRetryable || error.statusCode === 404);

/** Modelo principal, con salto automático al de respaldo si Google lo rechaza o no contesta. */
export function crearModelo() {
  const respaldo = google(RESPALDO);
  // Una vez que saltó, esa respuesta sigue con el de respaldo en los pasos que falten.
  let usarRespaldo = RESPALDO === PRINCIPAL;

  return wrapLanguageModel({
    model: google(PRINCIPAL),
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ model, params }) => {
        if (usarRespaldo) return respaldo.doStream(params);

        const demora = new AbortController();
        const reloj = setTimeout(() => demora.abort(), ESPERA_PRINCIPAL_MS);
        try {
          return await model.doStream({
            ...params,
            abortSignal: AbortSignal.any([demora.signal, ...(params.abortSignal ? [params.abortSignal] : [])]),
          });
        } catch (error) {
          const seDemoro = demora.signal.aborted && !params.abortSignal?.aborted;
          if (!seDemoro && !convieneRespaldo(error)) throw error;
          logger.warn(
            { err: error, principal: PRINCIPAL, respaldo: RESPALDO, seDemoro },
            "El modelo principal no respondió, uso el de respaldo",
          );
          usarRespaldo = true;
        } finally {
          clearTimeout(reloj);
        }
        return respaldo.doStream(params);
      },
    },
  });
}
