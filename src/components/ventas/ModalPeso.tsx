"use client";

import { useState } from "react";
import { cantidadConUnidad, importe, pesos } from "@/lib/unidades";

interface Props {
  producto: { nombre: string; precio: number; stock: number };
  onClose: () => void;
  onConfirmar: (gramos: number) => void;
}

export default function ModalPeso({ producto, onClose, onConfirmar }: Props) {
  const [texto, setTexto] = useState("");
  const gramos = Math.trunc(Number(texto)) || 0;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={`Peso de ${producto.nombre}`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onSubmit={(e) => {
          e.preventDefault();
          if (gramos > 0) onConfirmar(gramos);
        }}
        className="bg-white dark:bg-[#1e2736] w-full max-w-sm rounded-2xl shadow-2xl p-6 flex flex-col gap-4"
      >
        <div className="flex justify-between items-start gap-3">
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">Ingresar peso</h3>
            <p className="text-sm text-gray-500">{producto.nombre}. Quedan {cantidadConUnidad(producto.stock, true)}.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="-mt-2 -mr-2 h-11 w-11 shrink-0 flex items-center justify-center text-gray-500">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="relative">
          <input
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            max={producto.stock}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            aria-label="Peso en gramos"
            className="w-full text-center text-4xl font-bold py-4 rounded-xl bg-gray-50 dark:bg-[#151a25] border-2 border-indigo-100 focus:border-indigo-500 outline-none text-gray-900 dark:text-white"
            placeholder="0"
            autoFocus
          />
          <span className="absolute right-6 top-1/2 -translate-y-1/2 text-gray-500 font-bold">g</span>
        </div>

        <p className="text-center text-sm text-gray-500">
          {pesos(producto.precio)} por kg
          <span className="text-indigo-600 font-bold text-lg mt-1 block">= {pesos(importe(producto.precio, gramos, true))}</span>
        </p>

        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={onClose} className="h-12 rounded-lg border border-gray-200 text-gray-700 dark:text-white font-bold hover:bg-gray-50">Cancelar</button>
          <button type="submit" disabled={gramos <= 0} className="h-12 rounded-lg bg-indigo-600 text-white font-bold hover:bg-indigo-700 disabled:opacity-50">Agregar</button>
        </div>
      </form>
    </div>
  );
}
