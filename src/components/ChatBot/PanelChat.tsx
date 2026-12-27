"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai/ui";
import { useEffect, useRef, useState } from "react";
import MensajeMarkdown from "./MensajeMarkdown";

const LARGO_MAXIMO = 2000;
const MENSAJES_A_ENVIAR = 12;

const SUGERENCIAS_COMUNES = ["¿Qué productos tienen stock bajo?", "¿Qué clientes deben plata?", "¿Qué promociones están activas?"];
const SUGERENCIAS_ADMIN = ["¿Cuánto se vendió este mes?", "¿Cuáles son los productos más vendidos?", ...SUGERENCIAS_COMUNES.slice(0, 2)];

const ACTIVIDAD: Record<string, string> = {
  "tool-resumenNegocio": "Revisando el negocio",
  "tool-buscarProductos": "Buscando en el inventario",
  "tool-consultarVentas": "Consultando ventas",
  "tool-detalleVenta": "Abriendo la venta",
  "tool-buscarClientes": "Buscando clientes",
  "tool-movimientosCliente": "Revisando movimientos",
  "tool-buscarProveedores": "Buscando proveedores",
  "tool-buscarPromociones": "Buscando promociones",
  "tool-rankingProductos": "Armando el ranking",
  "tool-analizarVentas": "Analizando ventas",
};

const textoDe = (mensaje: UIMessage) =>
  mensaje.parts
    .flatMap((parte) => (parte.type === "text" ? [parte.text] : []))
    .join("\n\n")
    .trim();

const transporte = new DefaultChatTransport({
  api: "/api/chat",
  // Se manda solo el texto de los últimos mensajes: los datos se consultan siempre de nuevo.
  prepareSendMessagesRequest: ({ messages }) => ({
    body: {
      messages: messages.slice(-MENSAJES_A_ENVIAR).map((mensaje) => ({
        role: mensaje.role,
        parts: [{ type: "text", text: textoDe(mensaje) }],
      })),
    },
  }),
});

function mensajeDeError(error: Error): string {
  if (error instanceof TypeError) return "No hay conexión con el servidor. Revisá tu internet y probá de nuevo.";
  try {
    const { error: detalle } = JSON.parse(error.message);
    if (typeof detalle === "string") return detalle;
  } catch {
    // No era JSON: es el texto que mandó el stream, o una página de error del servidor.
  }
  const mostrable = error.message && error.message.length < 200 && !error.message.trimStart().startsWith("<");
  return mostrable ? error.message : "El asistente no está disponible en este momento. Probá de nuevo.";
}

interface PanelChatProps {
  abierto: boolean;
  esAdmin: boolean;
  onCerrar: () => void;
}

export default function PanelChat({ abierto, esAdmin, onCerrar }: PanelChatProps) {
  const [texto, setTexto] = useState("");
  const [detenida, setDetenida] = useState(false);
  const { messages, sendMessage, status, stop, error, regenerate, setMessages, clearError } = useChat({
    transport: transporte,
    throttle: 50,
  });

  const listaRef = useRef<HTMLDivElement>(null);
  const entradaRef = useRef<HTMLTextAreaElement>(null);
  const seguirAbajo = useRef(true);

  const ocupado = status === "submitted" || status === "streaming";
  const ultimo = messages.at(-1);
  const respuesta = ultimo?.role === "assistant" ? textoDe(ultimo) : "";
  const sinRespuesta = status === "ready" && ultimo !== undefined && !respuesta && !detenida;

  // Mientras no haya texto nuevo, se cuenta qué está haciendo.
  const ultimaParte = ultimo?.role === "assistant" ? ultimo.parts.at(-1) : undefined;
  const escribiendo = ultimaParte?.type === "text" && ultimaParte.text.length > 0;
  const actividad = (ultimaParte && ACTIVIDAD[ultimaParte.type]) || "Pensando";

  useEffect(() => {
    if (abierto) entradaRef.current?.focus();
  }, [abierto]);

  // Acompaña la respuesta, salvo que el usuario haya subido a leer algo anterior.
  useEffect(() => {
    const lista = listaRef.current;
    if (abierto && lista && seguirAbajo.current) lista.scrollTop = lista.scrollHeight;
  }, [messages, status, abierto]);

  const enviar = (consulta: string) => {
    const limpia = consulta.trim();
    if (!limpia || ocupado) return;
    seguirAbajo.current = true;
    setDetenida(false);
    setTexto("");
    entradaRef.current?.focus();
    void sendMessage({ text: limpia });
  };

  const reintentar = () => {
    seguirAbajo.current = true;
    setDetenida(false);
    void regenerate();
    entradaRef.current?.focus();
  };

  const detener = () => {
    setDetenida(true);
    void stop();
    entradaRef.current?.focus();
  };

  const empezarDeNuevo = () => {
    void stop();
    setMessages([]);
    setDetenida(false);
    clearError();
    entradaRef.current?.focus();
  };

  return (
    <section
      role="dialog"
      aria-label="Asistente GestionAR"
      hidden={!abierto}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCerrar();
      }}
      className={`${abierto ? "flex" : "hidden"} fixed bottom-24 right-4 sm:right-6 w-[calc(100vw-2rem)] sm:w-[420px] h-[min(620px,calc(100dvh-11rem))] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex-col overflow-hidden z-50 font-display`}
    >
      <header className="bg-black p-4 flex items-center justify-between text-white shrink-0">
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.png" alt="" className="w-6 h-6 object-contain" />
          <h3 className="font-bold">Asistente GestionAR</h3>
        </div>
        <div className="flex items-center gap-3">
          {messages.length > 0 && (
            <button type="button" onClick={empezarDeNuevo} aria-label="Empezar una conversación nueva" title="Conversación nueva" className="flex text-white/70 hover:text-white transition-colors">
              <span className="material-symbols-outlined text-xl" aria-hidden="true">restart_alt</span>
            </button>
          )}
          <button type="button" onClick={onCerrar} aria-label="Cerrar asistente" title="Cerrar" className="flex text-white/70 hover:text-white transition-colors">
            <span className="material-symbols-outlined text-xl" aria-hidden="true">close</span>
          </button>
        </div>
      </header>

      <div
        ref={listaRef}
        role="log"
        aria-busy={ocupado}
        onScroll={({ currentTarget: lista }) => {
          seguirAbajo.current = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 60;
        }}
        className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4 bg-slate-50 dark:bg-slate-950 custom-scrollbar"
      >
        {messages.length === 0 && (
          <div className="min-h-full flex flex-col items-center justify-center text-center gap-4">
            <p className="text-sm text-slate-500 dark:text-slate-400">¡Hola! Preguntame lo que necesites saber del negocio.</p>
            <div className="flex w-full flex-col gap-2">
              {(esAdmin ? SUGERENCIAS_ADMIN : SUGERENCIAS_COMUNES).map((sugerencia) => (
                <button
                  key={sugerencia}
                  type="button"
                  onClick={() => enviar(sugerencia)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-left text-sm text-slate-700 transition-colors hover:border-black hover:text-black dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {sugerencia}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((mensaje) => {
          const contenido = textoDe(mensaje);
          if (!contenido) return null;
          return mensaje.role === "user" ? (
            <div key={mensaje.id} className="flex justify-end">
              <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-black px-4 py-2 text-sm leading-relaxed text-white dark:bg-white dark:text-black">
                {contenido}
              </div>
            </div>
          ) : (
            <div key={mensaje.id} className="flex justify-start">
              <div className="max-w-[95%] min-w-0 break-words rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-2 text-sm leading-relaxed text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                <MensajeMarkdown texto={contenido} />
              </div>
            </div>
          );
        })}

        {ocupado && !escribiendo && (
          <div role="status" className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <span className="h-2 w-2 rounded-full bg-slate-400 animate-pulse" aria-hidden="true" />
            {actividad}…
          </div>
        )}

        {detenida && !ocupado && <p className="text-xs text-slate-500 dark:text-slate-400">Respuesta detenida.</p>}

        {(error || sinRespuesta) && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            <p>{error ? mensajeDeError(error) : "La respuesta no llegó a completarse."}</p>
            <button type="button" onClick={reintentar} className="mt-2 font-semibold underline underline-offset-2">
              Reintentar
            </button>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          enviar(texto);
        }}
        className="p-3 bg-black shrink-0"
      >
        <div className="relative flex items-end">
          <textarea
            ref={entradaRef}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                enviar(texto);
              }
            }}
            rows={1}
            maxLength={LARGO_MAXIMO}
            aria-label="Tu consulta"
            placeholder="Escribí tu consulta..."
            className="block w-full max-h-32 resize-none field-sizing-content bg-white/10 border border-white/20 rounded-3xl pl-4 pr-12 py-3 text-base sm:text-sm text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-white/40"
          />
          {ocupado ? (
            <button type="button" onClick={detener} aria-label="Detener respuesta" title="Detener" className="absolute right-1.5 bottom-1.5 p-2 bg-white hover:bg-gray-200 text-black rounded-full flex transition-colors">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">stop</span>
            </button>
          ) : (
            <button type="submit" disabled={!texto.trim()} aria-label="Enviar" title="Enviar" className="absolute right-1.5 bottom-1.5 p-2 bg-white hover:bg-gray-200 disabled:bg-white/20 disabled:cursor-not-allowed text-black disabled:text-white/50 rounded-full flex transition-colors">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">send</span>
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
