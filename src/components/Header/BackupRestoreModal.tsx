"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { restoreFromBackup } from "@/actions/restore";

type Mensaje = { texto: string; ok: boolean };

const TAMANIO_MAXIMO = 4 * 1024 * 1024; // lo que acepta el servidor en un pedido

export default function BackupRestoreModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return isOpen ? <Contenido onClose={onClose} /> : null;
}

function Contenido({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [descargando, setDescargando] = useState(false);
  const [restaurando, setRestaurando] = useState(false);
  const [archivo, setArchivo] = useState<File | null>(null);

  const descargar = async () => {
    setDescargando(true);
    setMensaje(null);
    try {
      const res = await fetch("/api/backup");
      if (!res.ok) throw new Error();
      const nombre = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "GestionAR_Backup.json";
      const url = URL.createObjectURL(await res.blob());
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombre;
      enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMensaje({ texto: `Se descargó ${nombre}. Guardalo en un lugar seguro.`, ok: true });
    } catch {
      setMensaje({ texto: "No se pudo descargar el backup. Probá de nuevo.", ok: false });
    } finally {
      setDescargando(false);
    }
  };

  const restaurar = async () => {
    if (!archivo) return;
    setRestaurando(true);
    setMensaje(null);
    try {
      const res = await restoreFromBackup(await archivo.text());
      setMensaje({ texto: res.message, ok: res.success });
      if (res.success) {
        setArchivo(null);
        router.refresh();
      }
    } catch {
      setMensaje({ texto: "Se cortó la conexión. Recargá la página y revisá tus datos antes de reintentar.", ok: false });
    } finally {
      setRestaurando(false);
    }
  };

  const ocupado = descargando || restaurando;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 whitespace-normal">
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-backup" className="bg-white rounded-xl shadow-xl p-5 sm:p-6 w-full max-w-lg max-h-full overflow-y-auto flex flex-col gap-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="titulo-backup" className="text-xl font-bold">Backup</h2>
          <button type="button" onClick={onClose} disabled={ocupado} aria-label="Cerrar" className="h-11 w-11 -mr-3 flex items-center justify-center text-gray-500 hover:text-black disabled:opacity-40">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {mensaje && (
          <p role="status" className={`p-3 rounded-lg text-sm font-medium ${mensaje.ok ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
            {mensaje.texto}
          </p>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="font-bold">Guardar una copia</h3>
          <p className="text-sm text-gray-600">Descarga un archivo con productos, clientes, ventas, promociones y proveedores. No incluye los usuarios.</p>
          <button type="button" onClick={descargar} disabled={ocupado} className="flex items-center justify-center gap-2 h-11 bg-emerald-700 text-white rounded-lg font-medium hover:bg-emerald-800 disabled:opacity-50">
            <span className="material-symbols-outlined text-[20px]">download</span>
            {descargando ? "Armando el backup..." : "Descargar backup"}
          </button>
        </section>

        <section className="flex flex-col gap-2 border-t border-gray-200 pt-5">
          <h3 className="font-bold">Restaurar una copia</h3>
          <label className="text-sm text-gray-600" htmlFor="archivo-backup">Elegí un archivo descargado desde acá.</label>
          <input
            id="archivo-backup"
            type="file"
            accept=".json,application/json"
            disabled={ocupado}
            onChange={(e) => {
              const elegido = e.target.files?.[0] ?? null;
              const pesado = !!elegido && elegido.size > TAMANIO_MAXIMO;
              setMensaje(pesado ? { texto: "El archivo pesa más de 4 MB y no se puede restaurar desde acá.", ok: false } : null);
              setArchivo(pesado ? null : elegido);
            }}
            className="block w-full text-sm text-gray-600 file:mr-4 file:h-11 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-gray-100 file:text-gray-800 hover:file:bg-gray-200"
          />
          {archivo && (
            <div className="mt-2 p-4 rounded-lg bg-red-50 border border-red-200 flex flex-col gap-3">
              <p className="text-sm text-red-900">
                <strong>Se borra todo lo que hay cargado ahora</strong> y se reemplaza por lo de {archivo.name}. No se puede deshacer: descargá antes una copia de lo actual.
              </p>
              <button type="button" onClick={restaurar} disabled={ocupado} className="h-11 rounded-lg bg-red-700 text-white font-bold hover:bg-red-800 disabled:opacity-50">
                {restaurando ? "Restaurando..." : "Borrar lo actual y restaurar"}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
