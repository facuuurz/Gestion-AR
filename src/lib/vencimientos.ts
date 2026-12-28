import { formatearSoloFecha, hoyComoFecha } from "@/lib/fechas";
import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

const DIAS_DE_AVISO = 7;

/** Avisa de los productos con stock vencidos o por vencer, una vez por semana cada uno. */
export async function avisarVencimientos() {
  const hoy = hoyComoFecha();
  const productos = await prisma.producto.findMany({
    where: { stock: { gt: 0 }, fechaVencimiento: { not: null, lte: hoyComoFecha(new Date(), DIAS_DE_AVISO) } },
    select: { id: true, nombre: true, fechaVencimiento: true },
  });

  const yaAvisados = new Set(
    (
      await prisma.notification.findMany({
        where: {
          type: { in: ["PRODUCT_EXPIRED", "PRODUCT_EXPIRING"] },
          createdAt: { gte: new Date(Date.now() - DIAS_DE_AVISO * 86_400_000) },
        },
        select: { type: true, linkUrl: true },
      })
    ).map((n) => `${n.type} ${n.linkUrl}`),
  );

  let avisos = 0;
  for (const p of productos) {
    const vencido = p.fechaVencimiento! < hoy;
    const tipo = vencido ? "PRODUCT_EXPIRED" : "PRODUCT_EXPIRING";
    const enlace = `/inventario/detalles-producto/${p.id}`;
    if (yaAvisados.has(`${tipo} ${enlace}`)) continue;

    const fecha = formatearSoloFecha(p.fechaVencimiento!);
    await createNotification(
      ["SUPERADMIN", "ADMIN"],
      tipo,
      vencido ? `El producto "${p.nombre}" venció el ${fecha}.` : `El producto "${p.nombre}" vence el ${fecha}.`,
      enlace,
    );
    avisos++;
  }
  return avisos;
}
