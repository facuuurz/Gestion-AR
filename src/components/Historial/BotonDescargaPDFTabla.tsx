"use client";

import { useState } from "react";
import { toast } from "react-hot-toast";
import { obtenerDetalleVenta } from "@/actions/ventas";
import { descargarPdfDeVenta } from "@/lib/venta-pdf";

interface Props {
  ventaId: number;
}

export default function BotonDescargaPDFTabla({ ventaId }: Props) {
  const [loading, setLoading] = useState(false);

  const handleDownload = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    setLoading(true);
    try {
      const venta = await obtenerDetalleVenta(ventaId);
      if (!venta) {
        throw new Error("No se pudo obtener el detalle de la venta");
      }

      await descargarPdfDeVenta(venta);
    } catch (err) {
      console.error("Error al descargar PDF:", err);
      toast.error("No se pudo generar el PDF. Probá de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleDownload}
      disabled={loading}
      title="Descargar PDF"
      aria-label="Descargar PDF"
      className="h-9 w-9 rounded bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white transition-all duration-300 hover:scale-110 active:scale-95 cursor-pointer shadow-sm flex items-center justify-center"
    >
      <span className="material-symbols-outlined text-[18px]">
        {loading ? "hourglass_empty" : "download"}
      </span>
    </button>
  );
}
