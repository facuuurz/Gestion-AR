import type { obtenerDetalleVenta } from "@/actions/ventas";

export type DetalleVenta = NonNullable<Awaited<ReturnType<typeof obtenerDetalleVenta>>>;

/** Arma y descarga el PDF de una venta. jsPDF se carga recién acá porque pesa mucho. */
export async function descargarPdfDeVenta(venta: DetalleVenta) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF();
  
  // Título
  doc.setFontSize(22);
  doc.setTextColor(40);
  doc.text("DETALLE DE VENTA", 14, 22);
  
  // Línea separadora
  doc.setDrawColor(200);
  doc.line(14, 26, 196, 26);

  doc.setFontSize(11);
  doc.setTextColor(60);
  
  // Información general
  let yPos = 38;
  doc.text(`ID Venta:`, 14, yPos);
  doc.setFont(undefined, 'bold');
  doc.text(venta.idVisual, 45, yPos);
  doc.setFont(undefined, 'normal');
  
  yPos += 8;
  doc.text(`Fecha y Hora:`, 14, yPos);
  doc.text(`${venta.fecha} ${venta.hora}`, 45, yPos);
  
  yPos += 8;
  doc.text(`Vendedor:`, 14, yPos);
  doc.text(venta.vendedor, 45, yPos);
  
  yPos += 8;
  doc.text(`Cliente:`, 14, yPos);
  doc.text(venta.cliente, 45, yPos);
  
  yPos += 8;
  doc.setFontSize(12);
  doc.setTextColor(16, 185, 129); // Emerald 600
  doc.text(`Total Final:`, 14, yPos);
  doc.setFont(undefined, 'bold');
  doc.text(venta.totalFinal, 45, yPos);
  doc.setFont(undefined, 'normal');

  // Tabla de productos
  const tableColumn = ["Producto", "SKU", "Cant.", "Precio", "Subtotal"];
  const tableRows: string[][] = [];

  venta.productos.forEach((prod) => {
    const prodData = [
      prod.nombre,
      prod.sku,
      prod.cantidad,
      prod.precioUnitario,
      prod.subtotal
    ];
    tableRows.push(prodData);
  });

  autoTable(doc, {
    head: [tableColumn],
    body: tableRows,
    startY: yPos + 12,
    theme: 'striped',
    headStyles: { fillColor: [16, 185, 129], textColor: [255, 255, 255], fontStyle: 'bold' },
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: {
      2: { halign: 'center' }, // Cantidad
      3: { halign: 'right' },  // Precio
        4: { halign: 'right' },  // Subtotal
    }
  });

  const nombreArchivo = `venta_${venta.idVisual.replace("#", "")}_${venta.fecha.replace(/\//g, "-")}.pdf`;
  doc.save(nombreArchivo);
}
