"use server";

import { Prisma } from "@prisma/client";
import { rangoDePeriodo, type Periodo } from "@/lib/fechas";
import { prisma } from "@/lib/prisma";
import { exigirAdmin } from "@/lib/permisos";
import { cantidadConUnidad } from "@/lib/unidades";

export async function getEstadisticas() {
  try {
    await exigirAdmin();
    const inicio = (periodo: Periodo) => ({ fecha: { gte: rangoDePeriodo(periodo).desde } });
    const hace30Dias = rangoDePeriodo("ultimos_30_dias").desde!.toISOString();

    // Lo vendido por peso está en gramos y el precio es por kilo.
    const vendido = Prisma.sql`SUM(d.cantidad) / CASE WHEN p."esPorPeso" THEN 1000 ELSE 1 END`;
    const facturado = Prisma.sql`SUM(d.cantidad * d."precioUnit") / CASE WHEN p."esPorPeso" THEN 1000 ELSE 1 END`;
    const top5 = (metrica: Prisma.Sql) => prisma.$queryRaw<
      { productoId: number; nombre: string; esPorPeso: boolean; valor: Prisma.Decimal }[]
    >(Prisma.sql`
      SELECT p.id_producto AS "productoId", p.nombre_producto AS nombre, p."esPorPeso", ${metrica} AS valor
      FROM detalle_ventas d JOIN productos p ON p.id_producto = d."productoId"
      GROUP BY p.id_producto ORDER BY valor DESC LIMIT 5`);

    const [hoy, semana, mes, porDiaYHora, volumen, facturacion, huesos, deudoresPeligrosos] = await Promise.all([
      prisma.venta.aggregate({ where: inicio("hoy"), _sum: { total: true } }),
      prisma.venta.aggregate({ where: inicio("esta_semana"), _sum: { total: true } }),
      prisma.venta.aggregate({ where: inicio("este_mes"), _sum: { total: true } }),

      // Horarios y días pico, en hora argentina
      prisma.$queryRaw<{ dia: number; hora: number; ventas: number }[]>`
        SELECT EXTRACT(DOW FROM fecha - INTERVAL '3 hours')::int AS dia,
               EXTRACT(HOUR FROM fecha - INTERVAL '3 hours')::int AS hora, COUNT(*)::int AS ventas
        FROM ventas GROUP BY 1, 2`,

      top5(vendido),
      top5(facturado),

      // "Huesos": con stock y sin ventas en 30 días. Los gramos se comparan como kilos.
      prisma.$queryRaw<{ nombre: string; stock: number; esPorPeso: boolean }[]>`
        SELECT p.nombre_producto AS nombre, p.stock_inicial AS stock, p."esPorPeso"
        FROM productos p
        WHERE p.stock_inicial > 0 AND NOT EXISTS (
          SELECT 1 FROM detalle_ventas d JOIN ventas v ON v.id = d."ventaId"
          WHERE d."productoId" = p.id_producto AND v.fecha >= ${hace30Dias}::text::timestamp
        )
        ORDER BY p.stock_inicial / CASE WHEN p."esPorPeso" THEN 1000.0 ELSE 1 END DESC, p.id_producto LIMIT 5`,

      prisma.cuenta_corriente.findMany({
        where: { saldo: { lt: 0 } },
        orderBy: { saldo: "asc" }, // más negativo primero
        take: 5,
        select: { id: true, nombre: true, saldo: true, telefono: true },
      }),
    ]);

    const topVolumen = volumen.map(({ valor, ...p }) => ({ ...p, cantidad: Number(valor) }));
    const topFacturacion = facturacion.map(({ valor, ...p }) => ({ ...p, subtotal: Number(valor) }));

    const diasSemana = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
    const conteoDias: Record<string, number> = {};
    const conteoHoras: number[] = Array(24).fill(0);
    for (const { dia, hora, ventas } of porDiaYHora) {
      conteoDias[diasSemana[dia]] = (conteoDias[diasSemana[dia]] ?? 0) + ventas;
      conteoHoras[hora] += ventas;
    }
    const diaPico = Object.entries(conteoDias).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "N/A";
    const horaPico = porDiaYHora.length ? conteoHoras.indexOf(Math.max(...conteoHoras)) : -1;
    const txtHoraPico = horaPico !== -1 ? `${horaPico}:00 - ${horaPico + 1}:00` : 'N/A';

    // Generar arreglo de Trafico por Dia
    const traficoPorDia = [
      { dia: 'L', fullDia: 'Lunes', ventas: conteoDias['Lunes'] || 0 },
      { dia: 'M', fullDia: 'Martes', ventas: conteoDias['Martes'] || 0 },
      { dia: 'X', fullDia: 'Miércoles', ventas: conteoDias['Miércoles'] || 0 },
      { dia: 'J', fullDia: 'Jueves', ventas: conteoDias['Jueves'] || 0 },
      { dia: 'V', fullDia: 'Viernes', ventas: conteoDias['Viernes'] || 0 },
      { dia: 'S', fullDia: 'Sábado', ventas: conteoDias['Sábado'] || 0 },
      { dia: 'D', fullDia: 'Domingo', ventas: conteoDias['Domingo'] || 0 },
    ];

    return {
      facturacion: {
        hoy: Number(hoy._sum.total ?? 0),
        semana: Number(semana._sum.total ?? 0),
        mes: Number(mes._sum.total ?? 0)
      },
      picos: {
        dia: diaPico,
        hora: txtHoraPico,
        traficoPorDia: traficoPorDia
      },
      topVolumen,
      topFacturacion,
      huesos: huesos.map((h) => ({ nombre: h.nombre, stock: cantidadConUnidad(h.stock, h.esPorPeso) })),
      deudoresPeligrosos: deudoresPeligrosos.map(d => ({
        ...d,
        saldo: Number(d.saldo)
      }))
    };

  } catch (error) {
    console.error("Error obteniendo estadísticas:", error);
    throw new Error("No se pudieron cargar las estadísticas.");
  }
}
