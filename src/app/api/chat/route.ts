import {
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type ModelMessage,
  type UIMessageChunk,
} from "ai";
import type { GoogleLanguageModelOptions } from "@ai-sdk/google";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { logger } from "@/lib/logger";
import { MENSAJE_CORTADA, MENSAJE_DEMORA, mensajeDeError } from "@/lib/chat/errores";
import { crearHerramientas } from "@/lib/chat/herramientas";
import { crearInstrucciones } from "@/lib/chat/instrucciones";
import { esperaNecesaria } from "@/lib/chat/limites";
import { crearModelo } from "@/lib/chat/modelo";

export const maxDuration = 60;

const PASOS_MAXIMOS = 6;
const MENSAJES_DE_CONTEXTO = 12;
const LARGO_MAXIMO = 2000;
const LARGO_MAXIMO_HISTORIAL = 6000; // por mensaje anterior, para que el historial no se coma el cupo

const cuerpoSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        parts: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })),
      }),
    )
    .min(1)
    .max(200),
});

const responderError = (mensaje: string, status: number, headers?: HeadersInit) =>
  Response.json({ error: mensaje }, { status, headers });

/**
 * Del historial se usa solo el texto. Los resultados viejos de herramientas quedan afuera:
 * así el modelo está obligado a consultar datos frescos, se gastan menos tokens y nadie
 * puede inyectar resultados falsos desde el navegador.
 */
function prepararMensajes(mensajes: z.infer<typeof cuerpoSchema>["messages"]): ModelMessage[] {
  const conTexto = mensajes
    .map(({ role, parts }) => ({
      role,
      content: parts
        .filter((parte) => parte.type === "text")
        .map((parte) => parte.text ?? "")
        .join("\n")
        .trim(),
    }))
    .filter((mensaje) => mensaje.content.length > 0)
    .slice(-MENSAJES_DE_CONTEXTO)
    .map((mensaje, i, todos) =>
      i === todos.length - 1 ? mensaje : { ...mensaje, content: mensaje.content.slice(0, LARGO_MAXIMO_HISTORIAL) },
    );

  // Gemini espera que la conversación empiece con un mensaje del usuario.
  const primero = conTexto.findIndex((mensaje) => mensaje.role === "user");
  return primero === -1 ? [] : conTexto.slice(primero);
}

/**
 * Una demora o un corte por largo no son "error" para el SDK: la respuesta llegaría a medias
 * y parecería completa. Acá se convierten en un aviso visible.
 */
function avisarSiQuedoIncompleta() {
  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(parte, control) {
      if (parte.type === "abort") control.enqueue({ type: "error", errorText: MENSAJE_DEMORA });
      else if (parte.type === "finish" && parte.finishReason === "length") {
        control.enqueue({ type: "error", errorText: MENSAJE_CORTADA });
      } else control.enqueue(parte);
    },
  });
}

export async function POST(req: Request) {
  // El middleware no cubre /api, así que la sesión se valida acá.
  const sesion = await getSession();
  if (!sesion) return responderError("Tu sesión venció. Volvé a iniciar sesión.", 401);

  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    logger.error("Falta GOOGLE_GENERATIVE_AI_API_KEY: el asistente no puede funcionar");
    return responderError("El asistente todavía no está configurado. Avisale al administrador.", 503);
  }

  const cuerpo = cuerpoSchema.safeParse(await req.json().catch(() => null));
  const mensajes = cuerpo.success ? prepararMensajes(cuerpo.data.messages) : [];
  const ultimo = mensajes.at(-1);
  if (ultimo?.role !== "user") return responderError("No se recibió ninguna consulta.", 400);
  if (ultimo.content.length > LARGO_MAXIMO) {
    return responderError(`La consulta es muy larga (máximo ${LARGO_MAXIMO} caracteres).`, 413);
  }

  const espera = esperaNecesaria(sesion.userId);
  if (espera > 0) {
    return responderError(`Hiciste muchas consultas seguidas. Esperá ${espera} segundos.`, 429, {
      "Retry-After": String(espera),
    });
  }

  const resultado = streamText({
    model: crearModelo(),
    instructions: crearInstrucciones(sesion),
    messages: mensajes,
    tools: crearHerramientas(sesion),
    stopWhen: isStepCount(PASOS_MAXIMOS),
    // En el último paso no puede pedir más datos: tiene que contestar con lo que ya tiene.
    prepareStep: ({ stepNumber }) => (stepNumber === PASOS_MAXIMOS - 1 ? { toolChoice: "none" } : {}),
    providerOptions: {
      google: { thinkingConfig: { thinkingLevel: "low" } } satisfies GoogleLanguageModelOptions,
    },
    maxOutputTokens: 4000,
    maxRetries: 2,
    abortSignal: req.signal, // si el usuario corta o cierra, se deja de gastar cupo
    timeout: 55_000,
    onError: ({ error }) => {
      logger.error({ err: error, userId: sesion.userId }, "Error del asistente");
    },
    onAbort: () => {
      if (!req.signal.aborted) logger.error({ userId: sesion.userId }, "El asistente superó el tiempo máximo");
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: resultado.stream,
      sendReasoning: false,
      onError: mensajeDeError,
    }).pipeThrough(avisarSiQuedoIncompleta()),
  });
}
