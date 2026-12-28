"use server";

import { prisma } from "@/lib/prisma";
import { SinPermiso, exigirSesion } from "@/lib/permisos";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { condicionDeTexto } from "@/lib/chat/texto";
import { formatearFecha, formatearFechaHora, hoyComoFecha } from "@/lib/fechas";
import { logger } from "@/lib/logger";
import { createNotification } from "@/lib/notifications";
import { FILTRO_STOCK_BAJO, cantidadConUnidad, importe, pesos, tieneStockBajo } from "@/lib/unidades";

// --- TIPOS ---
type Filters = {
  category?: string;
  stockStatus?: string; // 'all' | 'low' | 'none'
  priceRange?: { min: string; max: string };
};

// 1. BUSCAR PRODUCTOS (CON FILTROS AVANZADOS)
export async function buscarProductosVenta(query: string, filters?: Filters) {
  try {
    await exigirSesion();
    const condiciones: Prisma.ProductoWhereInput[] = [];
    const texto = typeof query === "string" ? query.trim() : "";

    if (texto) {
      condiciones.push({
        OR: [
          { nombre: { contains: texto, mode: "insensitive" } },
          { codigoBarra: { contains: texto, mode: "insensitive" } },
        ],
      });
    }
    if (filters?.category && filters.category !== "Todas") {
      condiciones.push({ tipo: { equals: filters.category, mode: "insensitive" } });
    }

    if (filters?.stockStatus === "low") condiciones.push(FILTRO_STOCK_BAJO);
    else if (filters?.stockStatus === "none") condiciones.push({ stock: { lte: 0 } });
    else condiciones.push({ stock: { gt: 0 } });

    const min = parseFloat(filters?.priceRange?.min ?? "");
    const max = parseFloat(filters?.priceRange?.max ?? "");
    if (!isNaN(min)) condiciones.push({ precio: { gte: min } });
    if (!isNaN(max)) condiciones.push({ precio: { lte: max } });

    const productos = await prisma.producto.findMany({
      where: { AND: condiciones },
      take: 20,
      orderBy: [
        { fechaVencimiento: 'asc' },
        { nombre: 'asc' }
      ]
    });

    return productos.map((producto) => ({
      ...producto,
      precio: producto.precio.toNumber(),
    }));

  } catch (error) {
    logger.error({ err: error, query, filters }, "Error al buscar productos en el Punto de Venta");
    return [];
  }
}

// 2. BUSCAR CLIENTES
export async function buscarClienteVenta(query: string) {
  if (!query) return [];

  try {
    await exigirSesion();
    const clientes = await prisma.cuenta_corriente.findMany({
      where: {
        OR: [
          { nombre: { contains: query, mode: "insensitive" } },
          { cuit: { contains: query } },
        ]
      },
      take: 5
    });

    return clientes.map((cliente) => ({
      ...cliente,
      saldo: cliente.saldo.toNumber(),
    }));
  } catch (error) {
    logger.error({ err: error, query }, "Error al buscar cliente en el Punto de Venta");
    return [];
  }
}

// 3. OBTENER HISTORIAL
export type FiltrosHistorial = {
  empleadoId?: number;
  busqueda?: string;
  anio?: number;
  mes?: number;
  dia?: number;
  pagina?: number;
};

const VENTAS_POR_PAGINA = 50;

type VentaListada = {
  idRaw: number;
  id: string;
  fecha: string;
  cuit: string;
  clienteNombre: string;
  monto: string;
  vendedorNombre: string;
};

type PaginaDeVentas = { ventas: VentaListada[]; total: number; pagina: number; totalPaginas: number; error?: string };

export async function obtenerHistorialVentas(filtros: FiltrosHistorial = {}): Promise<PaginaDeVentas> {
  try {
    await exigirSesion();
    const { empleadoId, anio, mes, dia } = filtros;
    const pagina = Math.max(1, Math.trunc(Number(filtros.pagina)) || 1);

    // Se filtra en la base, sobre todas las ventas y en hora argentina.
    const condiciones: Prisma.Sql[] = [];
    const fechaLocal = Prisma.sql`(v.fecha - INTERVAL '3 hours')`;
    if (empleadoId) condiciones.push(Prisma.sql`v."userId" = ${Number(empleadoId)}`);
    if (anio) condiciones.push(Prisma.sql`EXTRACT(YEAR FROM ${fechaLocal}) = ${Number(anio)}`);
    if (mes) condiciones.push(Prisma.sql`EXTRACT(MONTH FROM ${fechaLocal}) = ${Number(mes)}`);
    if (dia) condiciones.push(Prisma.sql`EXTRACT(DAY FROM ${fechaLocal}) = ${Number(dia)}`);

    const busqueda = String(filtros.busqueda ?? "").trim().slice(0, 100);
    if (busqueda) {
      const alternativas: Prisma.Sql[] = [];
      const numero = /^(#?\s*(?:v-?)?)\s*(\d{1,9})$/i.exec(busqueda);
      if (numero) alternativas.push(Prisma.sql`v.id = ${Number(numero[2])}`);
      // "V-7" o "#7" es un número de venta. "7" solo también puede ser parte de un CUIT.
      const porTexto = !numero?.[1] && condicionDeTexto(busqueda, [
        Prisma.sql`COALESCE(c.razon_social, 'Consumidor Final')`,
        Prisma.sql`COALESCE(c.cuit, '')`,
        Prisma.sql`replace(COALESCE(c.cuit, ''), '-', '')`,
      ]);
      if (porTexto) alternativas.push(porTexto);
      if (alternativas.length) condiciones.push(Prisma.sql`(${Prisma.join(alternativas, " OR ")})`);
    }

    const filas = await prisma.$queryRaw<
      { id: number; fecha: Date; total: Prisma.Decimal; cliente: string | null; cuit: string | null; vendedor: string | null; cantidad: bigint }[]
    >(Prisma.sql`
      SELECT v.id, v.fecha, v.total, c.razon_social AS cliente, c.cuit,
             COALESCE(NULLIF(u.name, ''), u.username) AS vendedor, COUNT(*) OVER () AS cantidad
      FROM ventas v
      LEFT JOIN "Cuentas_corrientes" c ON c.id = v."cuentaCorrienteId"
      LEFT JOIN users u ON u.id = v."userId"
      ${condiciones.length ? Prisma.sql`WHERE ${Prisma.join(condiciones, " AND ")}` : Prisma.empty}
      ORDER BY v.fecha DESC, v.id DESC
      LIMIT ${VENTAS_POR_PAGINA} OFFSET ${(pagina - 1) * VENTAS_POR_PAGINA}`);

    // Una página que ya no existe (se borraron ventas, o un enlace viejo) vuelve a la primera.
    if (!filas.length && pagina > 1) return obtenerHistorialVentas({ ...filtros, pagina: 1 });

    const total = Number(filas[0]?.cantidad ?? 0);
    return {
      ventas: filas.map((venta) => ({
        idRaw: venta.id,
        id: `#V-${venta.id}`,
        fecha: formatearFecha(venta.fecha),
        cuit: venta.cuit || "-",
        clienteNombre: venta.cliente || "Consumidor Final",
        monto: pesos(venta.total),
        vendedorNombre: venta.vendedor || "Sistema",
      })),
      total,
      pagina,
      totalPaginas: Math.max(1, Math.ceil(total / VENTAS_POR_PAGINA)),
    };
  } catch (error) {
    logger.error({ err: error }, "Error al obtener el historial de ventas");
    return { ventas: [], total: 0, pagina: 1, totalPaginas: 1, error: "No se pudo cargar el historial. Probá de nuevo." };
  }
}

// 4. PROCESAR VENTA (CRÍTICO)

/** Problemas que se le pueden contar al vendedor tal cual. */
class ErrorDeVenta extends Error {}

export type LineaCarrito = { id: number; cantidad: number };

const lineasValidas = (lineas: unknown): lineas is LineaCarrito[] =>
  Array.isArray(lineas) &&
  lineas.length <= 200 &&
  lineas.every(
    (l) => Number.isInteger(l?.id) && l.id > 0 && Number.isInteger(l?.cantidad) && l.cantidad > 0 && l.cantidad <= 10_000_000,
  );

/**
 * La pantalla manda QUÉ se vende y cuánto. Los precios salen siempre de la base: si se aceptaran
 * los de la pantalla, cualquiera podría registrar una venta a $1. `totalMostrado` es lo que vio
 * el vendedor, para avisarle si un precio cambió mientras armaba el carrito.
 */
export async function procesarVenta(
  carrito: { productos: LineaCarrito[]; promociones: LineaCarrito[] },
  totalMostrado: number,
  clienteId?: number | null,
) {
  try {
    const session = await exigirSesion();
    if (!lineasValidas(carrito?.productos) || !lineasValidas(carrito?.promociones)) {
      throw new ErrorDeVenta("El carrito tiene datos que no son válidos. Volvé a armarlo.");
    }
    if (carrito.productos.length + carrito.promociones.length === 0) throw new ErrorDeVenta("El carrito está vacío.");

    const avisos: { type: "STOCK_LOW" | "STOCK_NONE"; message: string; productId: number }[] = [];

    const ventaId = await prisma.$transaction(async (tx) => {
      const hoy = hoyComoFecha();
      const promociones = await tx.promocion.findMany({
        where: {
          id: { in: carrito.promociones.map((p) => p.id) },
          activo: true,
          fechaInicio: { lte: hoy },
          fechaFin: { gte: hoy },
        },
        include: { items: true },
      });
      const promoPorId = new Map(promociones.map((p) => [p.id, p]));

      // Se desarma cada promo en sus productos, que es lo que descuenta stock.
      const lineas: { productoId: number; cantidad: number; precio?: number }[] = carrito.productos.map((l) => ({
        productoId: l.id,
        cantidad: l.cantidad,
      }));
      let total = 0;
      for (const { id, cantidad } of carrito.promociones) {
        const promo = promoPorId.get(id);
        if (!promo?.items.length) throw new ErrorDeVenta("Una de las promociones ya no está vigente. Sacala del carrito.");
        total += importe(Number(promo.precio), cantidad);
        for (const item of promo.items) {
          lineas.push({
            productoId: item.productoId,
            cantidad: item.cantidad * cantidad,
            precio: Number(item.precioPromocional),
          });
        }
      }

      const productos = await tx.producto.findMany({ where: { id: { in: lineas.map((l) => l.productoId) } } });
      const productoPorId = new Map(productos.map((p) => [p.id, p]));

      const detalles = lineas.map(({ productoId, cantidad, precio }) => {
        const producto = productoPorId.get(productoId);
        if (!producto) throw new ErrorDeVenta("Uno de los productos ya no existe. Sacalo del carrito.");
        const precioUnit = precio ?? Number(producto.precio);
        const subtotal = importe(precioUnit, cantidad, producto.esPorPeso);
        if (precio === undefined) total += subtotal;
        return { productoId, cantidad, precioUnit, subtotal };
      });
      total = importe(total, 1);

      if (!(Math.abs(total - Number(totalMostrado)) <= 0.01 * lineas.length + 0.01)) {
        throw new ErrorDeVenta(`Algún precio cambió mientras armabas la venta: ahora el total es ${pesos(total)}. Revisá el carrito y confirmá de nuevo.`);
      }

      // Un solo descuento por producto, siempre en el mismo orden para que dos ventas a la vez no se traben.
      const aDescontar = new Map<number, number>();
      for (const l of lineas) aDescontar.set(l.productoId, (aDescontar.get(l.productoId) ?? 0) + l.cantidad);
      for (const [id, cantidad] of [...aDescontar].sort((a, b) => a[0] - b[0])) {
        const producto = productoPorId.get(id)!;
        // La condición va en el mismo UPDATE: dos cajas no pueden vender la misma última unidad.
        const [fila] = await tx.$queryRaw<{ stock: number }[]>`
          UPDATE productos SET stock_inicial = stock_inicial - ${cantidad}, "updatedAt" = NOW()
          WHERE id_producto = ${id} AND stock_inicial >= ${cantidad}
          RETURNING stock_inicial AS stock`;
        if (!fila) {
          const actual = await tx.producto.findUnique({ where: { id }, select: { stock: true } });
          throw new ErrorDeVenta(
            `No alcanza el stock de "${producto.nombre}": quedan ${cantidadConUnidad(actual?.stock ?? 0, producto.esPorPeso)}`,
          );
        }

        if (fila.stock === 0) {
          avisos.push({ type: "STOCK_NONE", message: `El producto "${producto.nombre}" se quedó sin stock.`, productId: id });
        } else if (tieneStockBajo(fila.stock, producto.esPorPeso) && !tieneStockBajo(fila.stock + cantidad, producto.esPorPeso)) {
          avisos.push({
            type: "STOCK_LOW",
            message: `Queda poco stock (${cantidadConUnidad(fila.stock, producto.esPorPeso)}) del producto "${producto.nombre}".`,
            productId: id,
          });
        }
      }

      const venta = await tx.venta.create({
        data: {
          total,
          cuentaCorrienteId: clienteId || null,
          fecha: new Date(),
          userId: session.userId,
          detalles: { create: detalles },
        },
      });

      if (clienteId) {
        const cuenta = await tx.cuenta_corriente.update({
          where: { id: clienteId },
          data: { saldo: { decrement: total } },
        });
        // Con el saldo ya descontado: si se calculara antes, dos ventas juntas lo dejarían mal.
        const debe = Number(cuenta.saldo) < 0;
        await tx.cuenta_corriente.update({
          where: { id: clienteId },
          data: {
            estado: debe ? "Deudor" : "Al Día",
            saldoNegativoDesde: debe ? (cuenta.saldoNegativoDesde ?? new Date()) : null,
          },
        });
        await tx.movimiento.create({
          data: { cuentaCorrienteId: clienteId, descripcion: `Compra #V-${venta.id}`, monto: total, tipo: "DEBITO" },
        });
      }

      logger.info({ ventaId: venta.id, total, clienteId: clienteId || "Consumidor Final", items: detalles.length }, "Venta registrada");
      return venta.id;
    }, { timeout: 15_000 });

    // Fuera de la transacción: si falla un aviso, la venta igual queda registrada.
    await Promise.all(
      avisos.map((a) =>
        createNotification(["SUPERADMIN", "ADMIN"], a.type, a.message, `/inventario/detalles-producto/${a.productId}`),
      ),
    ).catch((error) => logger.error({ err: error }, "La venta se registró, pero falló un aviso de stock"));

    revalidatePath("/historial-ventas");
    revalidatePath("/inventario");
    if (clienteId) revalidatePath("/cuentas-corrientes");

    return { success: true as const, message: "Venta registrada con éxito", ventaId };
  } catch (error) {
    logger.error({ err: error, carrito, totalMostrado, clienteId }, "No se pudo registrar la venta");
    const conocido = error instanceof ErrorDeVenta || error instanceof SinPermiso;
    return {
      success: false as const,
      message: conocido ? (error as Error).message : "No se pudo registrar la venta. No se descontó nada: probá de nuevo.",
    };
  }
}

// 5. OBTENER CATEGORÍAS
export async function obtenerCategorias() {
  try {
    await exigirSesion();
    // Las básicas del formulario, las creadas por el usuario y las que ya usa algún producto.
    const [creadas, usadas] = await Promise.all([
      prisma.categoria.findMany({ select: { nombre: true } }),
      prisma.producto.findMany({ where: { tipo: { not: null } }, distinct: ["tipo"], select: { tipo: true } }),
    ]);
    const nombres = new Map<string, string>();
    for (const nombre of [...creadas.map((c) => c.nombre), ...usadas.map((p) => p.tipo!), "bebidas", "alimentos", "limpieza", "otros"]) {
      const limpio = nombre.trim();
      if (limpio && !nombres.has(limpio.toLowerCase())) nombres.set(limpio.toLowerCase(), limpio);
    }
    return [...nombres.values()].sort((a, b) => a.localeCompare(b, "es"));
  } catch (error) {
    logger.error({ err: error }, "Error al obtener categorías en ventas");
    return [];
  }
}

// 6. OBTENER DETALLE VENTA
export async function obtenerDetalleVenta(idRaw: number) {
  try {
    await exigirSesion();
    const venta = await prisma.venta.findUnique({
      where: { id: idRaw },
      include: {
        cuenta: { select: { nombre: true, cuit: true } },
        user: { select: { name: true, username: true } },
        detalles: { include: { producto: true }, orderBy: { id: "asc" } },
      }
    });

    if (!venta) {
      logger.warn({ ventaId: idRaw }, "Intento de acceder a un detalle de venta inexistente");
      return null;
    }

    const [fecha, hora] = formatearFechaHora(venta.fecha).split(", ");

    // El importe se recalcula: las ventas por peso anteriores a este arreglo quedaron guardadas
    // con el subtotal multiplicado por 1000.
    const productos = venta.detalles.map((det) => {
      const { esPorPeso } = det.producto;
      return {
        nombre: det.producto.nombre,
        sku: det.producto.codigoBarra || "S/C",
        cantidad: cantidadConUnidad(Number(det.cantidad), esPorPeso),
        precioUnitario: `${pesos(det.precioUnit)}${esPorPeso ? " /kg" : ""}`,
        importe: importe(Number(det.precioUnit), Number(det.cantidad), esPorPeso),
      };
    });

    const subtotalGeneral = productos.reduce((suma, p) => suma + p.importe, 0);
    const total = Number(venta.total);

    return {
      idVisual: `#V-${venta.id}`,
      fecha,
      hora,
      cliente: venta.cuenta ? `${venta.cuenta.nombre} (${venta.cuenta.cuit})` : "Consumidor Final",
      vendedor: venta.user?.name || venta.user?.username || "Sistema",
      productos: productos.map(({ importe: monto, ...p }) => ({ ...p, subtotal: pesos(monto) })),
      subtotalGeneral: pesos(subtotalGeneral),
      descuentoTotal: subtotalGeneral - total > 0.05 ? `-${pesos(subtotalGeneral - total)}` : null,
      totalFinal: pesos(total),
    };

  } catch (error) {
    logger.error({ err: error, ventaId: idRaw }, "Error al intentar obtener el detalle de la venta");
    return null;
  }
}