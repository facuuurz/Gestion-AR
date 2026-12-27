"use client";

import { useState, useTransition, type FormEvent } from "react";
import { crearProveedor, type State } from "@/actions/proveedores";
import InputConIcono from "@/components/Inventario/ui/InputConIcono";

export type ProveedorOpcion = { codigo: string; razonSocial: string };

interface AgregarProveedorModalProps {
  /** Lo que ya se había escrito en el campo, para no tipearlo dos veces. */
  codigoInicial?: string;
  /** Si se creó un proveedor, lo devuelve para dejarlo seleccionado. */
  onClose: (nuevo?: ProveedorOpcion) => void;
}

/** Se monta al abrirse, así cada vez arranca limpio. Va fuera del <form> del producto. */
export default function AgregarProveedorModal({ codigoInicial = "", onClose }: AgregarProveedorModalProps) {
  const [datos, setDatos] = useState({ codigo: codigoInicial, razonSocial: "", contacto: "", telefono: "", email: "" });
  const [errores, setErrores] = useState<State["errors"]>({});
  const [mensaje, setMensaje] = useState("");
  const [isPending, startTransition] = useTransition();

  const campo = (nombre: keyof typeof datos) => ({
    name: nombre,
    value: datos[nombre],
    disabled: isPending,
    error: errores?.[nombre]?.[0],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setDatos((previos) => ({ ...previos, [nombre]: e.target.value }));
      setErrores((previos) => ({ ...previos, [nombre]: undefined }));
      setMensaje("");
    },
  });

  const incompleto = !datos.codigo.trim() || !datos.razonSocial.trim();

  const guardar = (e: FormEvent) => {
    e.preventDefault();
    if (incompleto || isPending) return;

    const nuevo = { codigo: datos.codigo.trim(), razonSocial: datos.razonSocial.trim() };
    const formData = new FormData();
    Object.entries({ ...datos, ...nuevo }).forEach(([clave, valor]) => formData.set(clave, valor.trim()));

    startTransition(async () => {
      try {
        const resultado = await crearProveedor({}, formData);
        if (resultado.success) {
          onClose(nuevo);
          return;
        }
        setErrores(resultado.errors ?? {});
        // Si el error es de un campo puntual, ya se muestra debajo de ese campo.
        setMensaje(resultado.errors ? "" : resultado.message || "No se pudo guardar el proveedor.");
      } catch {
        setMensaje("No se pudo guardar el proveedor. Revisá tu conexión y probá de nuevo.");
      }
    });
  };

  const cerrar = () => {
    if (!isPending) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape") cerrar();
      }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={cerrar}></div>

      <form
        onSubmit={guardar}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-nuevo-proveedor"
        className="relative w-full max-w-lg max-h-[calc(100dvh-2rem)] bg-white dark:bg-[#1e1e1e] rounded-2xl shadow-2xl ring-1 ring-black/5 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
      >
        <div className="flex items-center justify-between p-5 border-b border-[#ededed] dark:border-[#333] shrink-0">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-neutral-700 dark:text-white">local_shipping</span>
            <h3 id="titulo-nuevo-proveedor" className="text-lg font-bold text-primary dark:text-white">Nuevo Proveedor</h3>
          </div>
          <button type="button" onClick={cerrar} aria-label="Cerrar" className="text-neutral-500 hover:text-neutral-800 dark:hover:text-white transition-colors cursor-pointer">
            <span className="material-symbols-outlined text-[24px]">close</span>
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-5 overflow-y-auto">
          <InputConIcono {...campo("codigo")} label="Código *" icon="badge" placeholder="Ej. PROV-2024" type="text" maxLength={20} autoComplete="off" autoFocus={!codigoInicial} />
          <InputConIcono {...campo("razonSocial")} label="Razón Social *" icon="domain" iconBgColor="bg-purple-100 text-purple-700" placeholder="Nombre de la empresa" type="text" autoComplete="off" autoFocus={!!codigoInicial} />
          <InputConIcono {...campo("contacto")} label="Contacto" icon="person" iconBgColor="bg-orange-100 text-orange-700" placeholder="Nombre del contacto" type="text" maxLength={50} autoComplete="off" />
          <InputConIcono {...campo("telefono")} label="Teléfono" icon="call" iconBgColor="bg-teal-100 text-teal-700" placeholder="Ej. 3434123456" type="tel" autoComplete="off" />
          <InputConIcono {...campo("email")} className="sm:col-span-2" label="Correo Electrónico" icon="mail" iconBgColor="bg-indigo-100 text-indigo-700" placeholder="correo@empresa.com" type="email" autoComplete="off" />

          {mensaje && (
            <p role="alert" className="sm:col-span-2 text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-md text-sm">{mensaje}</p>
          )}
        </div>

        <div className="p-5 bg-neutral-50 dark:bg-[#252525]/50 border-t border-[#ededed] dark:border-[#333] flex justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={cerrar}
            disabled={isPending}
            className="w-full md:w-auto h-10 px-4 rounded-lg text-sm font-semibold text-neutral-700 dark:text-neutral-200 bg-white dark:bg-transparent border border-neutral-300 dark:border-neutral-600 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-all duration-300 hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isPending || incompleto}
            className="w-full md:w-auto h-10 px-4 rounded-lg text-sm font-bold bg-neutral-800 hover:bg-black text-white shadow-sm transition-all duration-300 hover:scale-105 active:scale-95 hover:shadow-md cursor-pointer flex items-center justify-center gap-2 dark:bg-white dark:text-black disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span className={`material-symbols-outlined text-[18px] ${isPending ? "animate-spin" : ""}`}>{isPending ? "progress_activity" : "save"}</span>
            {isPending ? "Guardando..." : "Guardar Proveedor"}
          </button>
        </div>
      </form>
    </div>
  );
}
