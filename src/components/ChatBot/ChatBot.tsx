"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";

const cargarPanel = () => import("./PanelChat");

// El chat (SDK de IA + Markdown) pesa bastante, así que se descarga recién cuando se usa.
const PanelChat = dynamic(cargarPanel, {
  ssr: false,
  loading: () => (
    <div className="fixed bottom-24 right-4 sm:right-6 z-50 rounded-2xl bg-black px-5 py-4 text-sm text-white shadow-2xl">
      Abriendo el asistente…
    </div>
  ),
});

export default function ChatBot({ esAdmin }: { esAdmin: boolean }) {
  const [abierto, setAbierto] = useState(false);
  // Una vez abierto queda montado: al cerrarlo no se pierde la conversación.
  const [montado, setMontado] = useState(false);
  const botonRef = useRef<HTMLButtonElement>(null);

  const alternar = () => {
    setMontado(true);
    setAbierto((estaba) => !estaba);
  };

  const cerrar = () => {
    setAbierto(false);
    botonRef.current?.focus();
  };

  return (
    <>
      <button
        ref={botonRef}
        type="button"
        onClick={alternar}
        onPointerEnter={() => void cargarPanel()}
        aria-label={abierto ? "Cerrar asistente" : "Abrir asistente"}
        aria-expanded={abierto}
        className="fixed bottom-6 right-4 sm:right-6 w-14 h-14 bg-black hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-slate-200 dark:text-black rounded-full flex items-center justify-center shadow-lg transition-transform hover:scale-105 active:scale-95 z-50"
      >
        <span className="material-symbols-outlined text-2xl" aria-hidden="true">
          {abierto ? "close" : "chat"}
        </span>
      </button>

      {montado && <PanelChat abierto={abierto} esAdmin={esAdmin} onCerrar={cerrar} />}
    </>
  );
}
