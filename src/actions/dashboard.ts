"use server";

import { prisma } from "@/lib/prisma";
import { hoyComoFecha, rangoDePeriodo } from "@/lib/fechas";
import { logger } from "@/lib/logger";
import { esAdministrador, exigirSesion } from "@/lib/permisos";
import { FILTRO_STOCK_BAJO } from "@/lib/unidades";

const DIAS_DE_AVISO = 7;

/** Datos del Panel. Un empleado ve solo sus propias ventas, igual que en Estadísticas. */
export async function obtenerMetricasDashboard() {
  const session = await exigirSesion();
  const esAdmin = esAdministrador(session);
  const hoy = hoyComoFecha();
  const propias = esAdmin ? {} : { userId: session.userId };
  const vendido = (periodo: "hoy" | "ayer") => {
    const { desde, hasta } = rangoDePeriodo(periodo);
    return prisma.venta.aggregate({ where: { ...propias, fecha: { gte: desde, lt: hasta } }, _sum: { total: true }, _count: true });
  };

  try {
    const [
      ventasHoy, ventasAyer, ultimasVentas,
      totalProductos, stockBajo, sinStock, vencidos, porVencer,
      totalClientes, deuda, promocionesActivas, totalProveedores,
    ] = await Promise.all([
      vendido("hoy"),
      vendido("ayer"),
      prisma.venta.findMany({
        where: propias,
        orderBy: { fecha: "desc" },
        take: 5,
        select: { id: true, fecha: true, total: true, cuenta: { select: { nombre: true } } },
      }),
      prisma.producto.count(),
      prisma.producto.count({ where: FILTRO_STOCK_BAJO }),
      prisma.producto.count({ where: { stock: { lte: 0 } } }),
      prisma.producto.count({ where: { stock: { gt: 0 }, fechaVencimiento: { lt: hoy } } }),
      prisma.producto.count({
        where: { stock: { gt: 0 }, fechaVencimiento: { gte: hoy, lte: hoyComoFecha(new Date(), DIAS_DE_AVISO) } },
      }),
      prisma.cuenta_corriente.count(),
      prisma.cuenta_corriente.aggregate({ _sum: { saldo: true }, _count: true, where: { saldo: { lt: 0 } } }),
      prisma.promocion.count({
        where: { activo: true, fechaInicio: { lte: hoy }, fechaFin: { gte: hoy }, items: { some: {} } },
      }),
      prisma.proveedor.count({ where: { activo: true } }),
    ]);

    return {
      nombre: session.name || session.username,
      esAdmin,
      hoy: { total: Number(ventasHoy._sum.total ?? 0), cantidad: ventasHoy._count },
      ayer: { total: Number(ventasAyer._sum.total ?? 0), cantidad: ventasAyer._count },
      ultimasVentas: ultimasVentas.map((v) => ({
        id: v.id, fecha: v.fecha, total: Number(v.total), cliente: v.cuenta?.nombre ?? "Consumidor Final",
      })),
      totalProductos, stockBajo, sinStock, vencidos, porVencer,
      totalClientes, deudores: deuda._count, deudaTotal: Math.abs(Number(deuda._sum.saldo ?? 0)),
      promocionesActivas, totalProveedores,
    };
  } catch (error) {
    logger.error({ err: error }, "Error al cargar el Panel");
    return null;
  }
}
