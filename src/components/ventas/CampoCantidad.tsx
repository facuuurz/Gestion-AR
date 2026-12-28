"use client";

import { useState } from "react";

interface Props {
  nombre: string;
  cantidad: number; // gramos si es por peso
  maximo: number;
  esPorPeso: boolean;
  onCambiar: (cantidad: number) => void;
  onSinStock: () => void;
}

/** Cantidad del carrito que se puede escribir a mano. */
export default function CampoCantidad({ nombre, cantidad, maximo, esPorPeso, onCambiar, onSinStock }: Props) {
  // Mientras se escribe se guarda el texto tal cual, para poder borrar el número y poner otro.
  const [texto, setTexto] = useState<string | null>(null);
  const visible = texto ?? String(cantidad);

  const escribir = (valor: string) => {
    const digitos = valor.replace(/\D/g, "").slice(0, 7);
    const numero = Number(digitos);
    if (numero > maximo) {
      setTexto(String(maximo));
      onCambiar(maximo);
      onSinStock();
      return;
    }
    setTexto(digitos);
    if (numero > 0) onCambiar(numero);
  };

  return (
    <label className="flex items-center h-10 px-1 cursor-text">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={`Cantidad de ${nombre}${esPorPeso ? ", en gramos" : ""}`}
        value={visible}
        onChange={(e) => escribir(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => setTexto(null)} // vacío o en cero: vuelve a la última cantidad válida
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        style={{ width: `${Math.max(visible.length, 2) + 1.5}ch` }}
        className="h-8 text-center font-bold text-gray-900 dark:text-white bg-transparent rounded-md outline-none hover:bg-neutral-100 focus:bg-neutral-100 focus:ring-2 focus:ring-blue-600"
      />
      {esPorPeso && <span className="font-bold text-neutral-500 pr-1">g</span>}
    </label>
  );
}
