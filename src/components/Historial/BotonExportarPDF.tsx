"use client";

import { useState } from "react";
import { toast } from "react-hot-toast";
import { descargarPdfDeVenta, type DetalleVenta } from "@/lib/venta-pdf";

interface Props {
  venta: DetalleVenta;
}

export default function BotonExportarPDF({ venta }: Props) {
  const [loading, setLoading] = useState(false);

  const handleExport = async () => {
    setLoading(true);
    try {
      await descargarPdfDeVenta(venta);
    } catch (err) {
      console.error("Error al exportar a PDF:", err);
      toast.error("No se pudo generar el PDF. Probá de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleExport}
      disabled={loading}
      className="px-5 h-11 justify-center bg-rose-600 hover:bg-rose-700 disabled:opacity-60 border border-rose-700 rounded-lg text-white font-semibold text-sm transition-colors flex items-center gap-2 cursor-pointer"
    >
      <span className="material-symbols-outlined text-lg">
        {loading ? "hourglass_empty" : "picture_as_pdf"}
      </span>
      {loading ? "Generando..." : "Exportar PDF"}
    </button>
  );
}
