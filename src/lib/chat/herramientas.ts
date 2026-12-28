import "server-only";
import { tool } from "ai";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import type { SessionPayload } from "@/lib/session";
import {
  PERIODOS,
  describirRango,
  formatearFechaHora,
  formatearSoloFecha,
  hoyComoFecha,
  resolverRango,
  type Rango,
} from "@/lib/fechas";
import { STOCK_BAJO_GRAMOS, STOCK_BAJO_UNIDADES, importe, tieneStockBajo } from "@/lib/unidades";
import { condicionDeTexto } from "./texto";

// Todas las herramientas son de SOLO LECTURA. Los umbrales y las cuentas replican los
// de las páginas (EstadoStockBadge, estadisticas.ts) para que el asistente y la
// pantalla den el mismo número.

const LIMITE_POR_DEFECTO = 15;
const LIMITE_MAXIMO = 50;

const ESPERA_MAXIMA_MS = 15_000;

const limite = z
  .number()
  .int()
  .min(1)
  .max(LIMITE_MAXIMO)
  .optional()
  .describe(`Cantidad de filas a traer (por defecto ${LIMITE_POR_DEFECTO}, máximo ${LIMITE_MAXIMO}).`);

const camposDeFecha = {
  periodo: z.enum(PERIODOS).optional().describe("Período predefinido. Preferilo antes que las fechas puntuales."),
  desde: z.string().optional().describe("Primer día a incluir, AAAA-MM-DD. Solo si ningún período sirve."),
  hasta: z.string().optional().describe("Último día a incluir, AAAA-MM-DD. Solo si ningún período sirve."),
};

// --- Formato -----------------------------------------------------------------

const formatoPesos = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 2,
});
const formatoNumero = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });

type Numerico = Prisma.Decimal | number | bigint | string | null | undefined;

// El espacio duro que mete Intl entre "$" y el número confunde a algunos modelos.
const pesos = (valor: Numerico) => formatoPesos.format(Number(valor ?? 0)).replace(/\u00a0/g, " ");

function cantidadConUnidad(valor: Numerico, esPorPeso: boolean): string {
  const cantidad = Number(valor ?? 0);
  if (!esPorPeso) return `${formatoNumero.format(cantidad)} u.`;
  return cantidad >= 1000
    ? `${formatoNumero.format(cantidad / 1000)} kg`
    : `${formatoNumero.format(cantidad)} g`;
}

function estadoDeStock(stock: number, esPorPeso: boolean): string {
  if (stock <= 0) return "Sin stock";
  return tieneStockBajo(stock, esPorPeso) ? "Stock bajo" : "En stock";
}

/** Saca los campos vacíos: son tokens que se pagan y no dicen nada. */
function compactar<T extends Record<string, unknown>>(fila: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(fila).filter(([, valor]) => valor !== null && valor !== undefined && valor !== ""),
  ) as Partial<T>;
}

/** Aclara cuántas filas hay en total, para que el modelo no confunda "lo que ve" con "lo que existe". */
function conTotal<T>(total: number, filas: T[]) {
  return {
    total,
    mostrados: filas.length,
    ...(total > filas.length && { aviso: `Hay ${total} en total y acá van solo ${filas.length}.` }),
    resultados: filas,
  };
}

// --- SQL ---------------------------------------------------------------------

const unir = (condiciones: Prisma.Sql[]) =>
  condiciones.length ? Prisma.sql`WHERE ${Prisma.join(condiciones, " AND ")}` : Prisma.empty;

// Los valores viajan como texto y los convierte Postgres. Sin el `::text`, el motor nativo de
// Prisma rechaza un string donde la base espera una fecha, y con un Date la zona horaria de la
// conexión podría correr la comparación (`fecha` es un TIMESTAMP sin zona, guardado en UTC).
const comoTimestamp = (fecha: Date) =>
  Prisma.sql`${fecha.toISOString().replace("T", " ").replace("Z", "")}::text::timestamp`;
const comoDia = (fecha: Date) => Prisma.sql`${fecha.toISOString().slice(0, 10)}::text::date`;
const comoNumero = (valor: number) => Prisma.sql`${String(valor)}::text::numeric`;

function condicionesDeFecha({ desde, hasta }: Rango): Prisma.Sql[] {
  return [
    ...(desde ? [Prisma.sql`v.fecha >= ${comoTimestamp(desde)}`] : []),
    ...(hasta ? [Prisma.sql`v.fecha < ${comoTimestamp(hasta)}`] : []),
  ];
}

const FECHA_LOCAL = Prisma.sql`(v.fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')`;

const STOCK_BAJO_SQL = Prisma.sql`p.stock_inicial > 0 AND p.stock_inicial <= CASE WHEN p."esPorPeso" THEN ${Prisma.raw(String(STOCK_BAJO_GRAMOS))} ELSE ${Prisma.raw(String(STOCK_BAJO_UNIDADES))} END`;

const VENDEDOR_SQL = Prisma.sql`COALESCE(NULLIF(u.name, ''), u.username, 'Sistema')`;

const CUIT_SQL = Prisma.sql`replace(c.cuit, '-', '')`; // se guarda con guiones, pero se busca de las dos formas

const contar = async (consulta: Prisma.Sql) =>
  Number((await prisma.$queryRaw<{ total: bigint }[]>(consulta))[0]?.total ?? 0);

// --- Herramientas --------------------------------------------------------------

export function crearHerramientas(sesion: Pick<SessionPayload, "userId" | "role">) {
  // El menú solo les muestra Estadísticas y la columna Vendedor a los administradores.
  // El asistente respeta lo mismo: a un empleado no le da facturación ni datos de otros vendedores.
  const esAdmin = sesion.role === "ADMIN" || sesion.role === "SUPERADMIN";

  /** Si la base falla, el modelo recibe un aviso corto y el detalle técnico queda solo en el log. */
  function segura<E, S>(nombre: string, ejecutar: (entrada: E) => Promise<S>) {
    return async (entrada: E): Promise<S | { error: string }> => {
      let reloj: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          ejecutar(entrada),
          new Promise<never>((_, rechazar) => {
            reloj = setTimeout(() => rechazar(new Error("La consulta tardó demasiado")), ESPERA_MAXIMA_MS);
          }),
        ]);
      } catch (error) {
        logger.error({ err: error, herramienta: nombre, userId: sesion.userId }, "Falló una herramienta del asistente");
        return { error: "No se pudo consultar la base de datos en este momento." };
      } finally {
        clearTimeout(reloj);
      }
    };
  }

  const comunes = {
    resumenNegocio: tool({
      description:
        "Panorama general: cantidad de productos, clientes, proveedores y promociones, stock bajo y sin stock, productos vencidos y deuda total de clientes. Usala para 'cuántos hay' o 'cómo está el negocio'.",
      inputSchema: z.object({}),
      execute: segura("resumenNegocio", async () => {
        const ahora = new Date();
        const [productos, clientes, proveedores, proveedoresActivos, promociones, promocionesActivas] =
          await Promise.all([
            prisma.$queryRaw<{ total: bigint; bajo: bigint; sin: bigint; vencidos: bigint }[]>(Prisma.sql`
              SELECT COUNT(*) AS total,
                     COUNT(*) FILTER (WHERE ${STOCK_BAJO_SQL}) AS bajo,
                     COUNT(*) FILTER (WHERE p.stock_inicial <= 0) AS sin,
                     COUNT(*) FILTER (WHERE p.fecha_vencimiento < ${comoDia(hoyComoFecha(ahora))}) AS vencidos
              FROM productos p`),
            prisma.$queryRaw<{ total: bigint; deudores: bigint; deuda: Prisma.Decimal | null }[]>(Prisma.sql`
              SELECT COUNT(*) AS total,
                     COUNT(*) FILTER (WHERE saldo < 0) AS deudores,
                     SUM(-saldo) FILTER (WHERE saldo < 0) AS deuda
              FROM "Cuentas_corrientes"`),
            prisma.proveedor.count(),
            prisma.proveedor.count({ where: { activo: true } }),
            prisma.promocion.count(),
            prisma.promocion.count({ where: filtroActivas(hoyComoFecha(ahora)) }),
          ]);

        return {
          productos: {
            total: Number(productos[0].total),
            conStockBajo: Number(productos[0].bajo),
            sinStock: Number(productos[0].sin),
            vencidos: Number(productos[0].vencidos),
          },
          clientes: {
            total: Number(clientes[0].total),
            conDeuda: Number(clientes[0].deudores),
            deudaTotal: pesos(clientes[0].deuda),
          },
          proveedores: { total: proveedores, activos: proveedoresActivos },
          promociones: { total: promociones, activas: promocionesActivas },
        };
      }),
    }),

    buscarProductos: tool({
      description:
        "Busca productos del inventario con precio, stock y vencimiento. Sin filtros lista todo el inventario.",
      inputSchema: z.object({
        busqueda: z
          .string()
          .optional()
          .describe('Palabras del nombre, o el código de barras. Solo lo distintivo: "coca cola", no "stock de coca cola".'),
        categoria: z.string().optional().describe('Tipo de producto, por ejemplo "bebidas".'),
        proveedor: z.string().optional().describe("Nombre (razón social) o código del proveedor."),
        stock: z
          .enum(["sin_stock", "bajo", "sin_stock_o_bajo", "con_stock"])
          .optional()
          .describe(`"bajo" es hasta ${STOCK_BAJO_UNIDADES} unidades o 1 kg.`),
        stockMaximo: z
          .number()
          .optional()
          .describe("Solo si el usuario da un número propio. En unidades, o en gramos para productos por peso."),
        precioMin: z.number().optional(),
        precioMax: z.number().optional(),
        vencimiento: z.enum(["vencidos", "por_vencer"]).optional(),
        dias: z.number().int().min(1).max(365).optional().describe('Días a futuro para "por_vencer" (por defecto 30).'),
        orden: z
          .enum(["nombre", "precio_asc", "precio_desc", "stock_asc", "stock_desc", "vencimiento"])
          .optional(),
        limite,
      }),
      execute: segura("buscarProductos", async (f) => {
        const condiciones: Prisma.Sql[] = [];
        const agregar = (condicion: Prisma.Sql | null) => condicion && condiciones.push(condicion);

        if (f.busqueda) {
          agregar(
            condicionDeTexto(f.busqueda, [
              Prisma.sql`p.nombre_producto`,
              Prisma.sql`p.codigo_barra`,
              Prisma.sql`p.tipo_producto`, // "lácteos" a secas suele ser la categoría
            ]),
          );
        }
        if (f.categoria) agregar(condicionDeTexto(f.categoria, [Prisma.sql`p.tipo_producto`]));
        if (f.proveedor) agregar(condicionDeTexto(f.proveedor, [Prisma.sql`pr."razonSocial"`, Prisma.sql`p.codigo_proveedor`]));
        if (f.stock === "sin_stock") agregar(Prisma.sql`p.stock_inicial <= 0`);
        if (f.stock === "bajo") agregar(Prisma.sql`(${STOCK_BAJO_SQL})`);
        if (f.stock === "sin_stock_o_bajo") agregar(Prisma.sql`(p.stock_inicial <= 0 OR (${STOCK_BAJO_SQL}))`);
        if (f.stock === "con_stock") agregar(Prisma.sql`p.stock_inicial > 0`);
        if (f.stockMaximo !== undefined) agregar(Prisma.sql`p.stock_inicial <= ${comoNumero(f.stockMaximo)}`);
        if (f.precioMin !== undefined) agregar(Prisma.sql`p.precio_unitario >= ${comoNumero(f.precioMin)}`);
        if (f.precioMax !== undefined) agregar(Prisma.sql`p.precio_unitario <= ${comoNumero(f.precioMax)}`);
        if (f.vencimiento) {
          const hoy = comoDia(hoyComoFecha());
          const limiteDias = comoDia(hoyComoFecha(new Date(), f.dias ?? 30));
          agregar(
            f.vencimiento === "vencidos"
              ? Prisma.sql`p.fecha_vencimiento < ${hoy}`
              : Prisma.sql`p.fecha_vencimiento >= ${hoy} AND p.fecha_vencimiento <= ${limiteDias}`,
          );
        }

        const ordenes = {
          nombre: Prisma.sql`p.nombre_producto ASC`,
          precio_asc: Prisma.sql`p.precio_unitario ASC`,
          precio_desc: Prisma.sql`p.precio_unitario DESC`,
          stock_asc: Prisma.sql`p.stock_inicial ASC`,
          stock_desc: Prisma.sql`p.stock_inicial DESC`,
          vencimiento: Prisma.sql`p.fecha_vencimiento ASC NULLS LAST`,
        };
        const orden = ordenes[f.orden ?? (f.vencimiento ? "vencimiento" : f.stock && f.stock !== "con_stock" ? "stock_asc" : "nombre")];
        const origen = Prisma.sql`FROM productos p LEFT JOIN proveedores pr ON pr.codigo = p.codigo_proveedor ${unir(condiciones)}`;

        const [total, filas] = await Promise.all([
          contar(Prisma.sql`SELECT COUNT(*) AS total ${origen}`),
          prisma.$queryRaw<
            {
              id: number;
              nombre: string;
              codigo: string | null;
              categoria: string | null;
              proveedor: string | null;
              stock: number;
              precio: Prisma.Decimal;
              vence: Date | null;
              esPorPeso: boolean;
            }[]
          >(Prisma.sql`
            SELECT p.id_producto AS id, p.nombre_producto AS nombre, p.codigo_barra AS codigo,
                   p.tipo_producto AS categoria, COALESCE(pr."razonSocial", p.codigo_proveedor) AS proveedor,
                   p.stock_inicial AS stock, p.precio_unitario AS precio, p.fecha_vencimiento AS vence, p."esPorPeso"
            ${origen}
            ORDER BY ${orden}, p.id_producto
            LIMIT ${f.limite ?? LIMITE_POR_DEFECTO}`),
        ]);

        return conTotal(
          total,
          filas.map((p) =>
            compactar({
              nombre: p.nombre,
              codigoBarra: p.codigo,
              categoria: p.categoria,
              proveedor: p.proveedor,
              precio: `${pesos(p.precio)}${p.esPorPeso ? " por kg" : ""}`,
              stock: cantidadConUnidad(p.stock, p.esPorPeso),
              estado: estadoDeStock(p.stock, p.esPorPeso),
              vencimiento: p.vence && formatearSoloFecha(p.vence),
              enlace: `/inventario/detalles-producto/${p.id}`,
            }),
          ),
        );
      }),
    }),

    consultarVentas: tool({
      description:
        "Ventas de un período: cuántas fueron y el listado de ventas." +
        (esAdmin
          ? " Incluye total facturado y ticket promedio, calculados sobre TODAS las ventas del filtro, no solo las listadas."
          : ""),
      inputSchema: z.object({
        ...camposDeFecha,
        cliente: z.string().optional().describe('Nombre o CUIT del cliente. Para ventas sin cliente usá "consumidor final".'),
        ...(esAdmin && { vendedor: z.string().optional().describe("Nombre o usuario del vendedor.") }),
        montoMin: z.number().optional(),
        montoMax: z.number().optional(),
        orden: z.enum(["recientes", "monto_desc", "monto_asc"]).optional(),
        limite,
      }),
      execute: segura("consultarVentas", async (f) => {
        const rango = resolverRango(f, "todo");
        if ("error" in rango) return rango;

        const condiciones = condicionesDeFecha(rango);
        const agregar = (condicion: Prisma.Sql | null) => condicion && condiciones.push(condicion);
        if (f.cliente) {
          agregar(
            /consumidor\s+final/i.test(f.cliente)
              ? Prisma.sql`v."cuentaCorrienteId" IS NULL`
              : condicionDeTexto(f.cliente, [Prisma.sql`c.razon_social`, CUIT_SQL]),
          );
        }
        const vendedor = esAdmin && "vendedor" in f ? (f.vendedor as string | undefined) : undefined;
        if (vendedor) agregar(condicionDeTexto(vendedor, [Prisma.sql`u.name`, Prisma.sql`u.username`]));
        if (f.montoMin !== undefined) agregar(Prisma.sql`v.total >= ${comoNumero(f.montoMin)}`);
        if (f.montoMax !== undefined) agregar(Prisma.sql`v.total <= ${comoNumero(f.montoMax)}`);

        const origen = Prisma.sql`
          FROM ventas v
          LEFT JOIN "Cuentas_corrientes" c ON c.id = v."cuentaCorrienteId"
          LEFT JOIN users u ON u.id = v."userId"
          ${unir(condiciones)}`;
        const orden = {
          recientes: Prisma.sql`v.fecha DESC`,
          monto_desc: Prisma.sql`v.total DESC`,
          monto_asc: Prisma.sql`v.total ASC`,
        }[f.orden ?? "recientes"];

        const [[totales], filas] = await Promise.all([
          prisma.$queryRaw<{ cantidad: bigint; total: Prisma.Decimal | null; promedio: Prisma.Decimal | null }[]>(
            Prisma.sql`SELECT COUNT(*) AS cantidad, SUM(v.total) AS total, AVG(v.total) AS promedio ${origen}`,
          ),
          prisma.$queryRaw<
            { id: number; fecha: Date; total: Prisma.Decimal; cliente: string | null; vendedor: string }[]
          >(Prisma.sql`
            SELECT v.id, v.fecha, v.total, c.razon_social AS cliente, ${VENDEDOR_SQL} AS vendedor
            ${origen}
            ORDER BY ${orden}, v.id DESC
            LIMIT ${f.limite ?? LIMITE_POR_DEFECTO}`),
        ]);

        return {
          periodo: describirRango(rango),
          ...(esAdmin && { totalFacturado: pesos(totales.total), ticketPromedio: pesos(totales.promedio) }),
          ...conTotal(
            Number(totales.cantidad),
            filas.map((v) => ({
              numero: v.id,
              fecha: formatearFechaHora(v.fecha),
              cliente: v.cliente ?? "Consumidor Final",
              ...(esAdmin && { vendedor: v.vendedor }),
              total: pesos(v.total),
              enlace: `/historial-ventas/${v.id}`,
            })),
          ),
        };
      }),
    }),

    detalleVenta: tool({
      description: "Productos, cantidades y precios de una venta puntual, por su número (V-123).",
      inputSchema: z.object({ numero: z.number().int().describe("Número de venta, sin el prefijo V-.") }),
      execute: segura("detalleVenta", async ({ numero }) => {
        const venta = await prisma.venta.findUnique({
          where: { id: numero },
          select: {
            fecha: true,
            total: true,
            cuenta: { select: { nombre: true } },
            user: { select: { name: true, username: true } },
            detalles: {
              select: {
                cantidad: true,
                precioUnit: true,
                subtotal: true,
                producto: { select: { nombre: true, esPorPeso: true } },
              },
            },
          },
        });
        if (!venta) return { error: `No existe la venta ${numero}.` };

        return {
          numero,
          fecha: formatearFechaHora(venta.fecha),
          cliente: venta.cuenta?.nombre ?? "Consumidor Final",
          ...(esAdmin && { vendedor: venta.user?.name || venta.user?.username || "Sistema" }),
          total: pesos(venta.total),
          productos: venta.detalles.map(({ producto, ...d }) => ({
            nombre: producto.nombre,
            cantidad: cantidadConUnidad(d.cantidad, producto.esPorPeso),
            precio: `${pesos(d.precioUnit)}${producto.esPorPeso ? " por kg" : ""}`,
            subtotal: pesos(importe(Number(d.precioUnit), Number(d.cantidad), producto.esPorPeso)),
          })),
          enlace: `/historial-ventas/${numero}`,
        };
      }),
    }),

    buscarClientes: tool({
      description:
        "Clientes con cuenta corriente: saldo, deuda y datos de contacto. Incluye la deuda total de los que cumplen el filtro.",
      inputSchema: z.object({
        busqueda: z.string().optional().describe("Nombre o CUIT."),
        ciudad: z.string().optional(),
        situacion: z.enum(["con_deuda", "al_dia"]).optional(),
        orden: z.enum(["nombre", "mayor_deuda", "mayor_saldo"]).optional(),
        limite,
      }),
      execute: segura("buscarClientes", async (f) => {
        const condiciones: Prisma.Sql[] = [];
        const agregar = (condicion: Prisma.Sql | null) => condicion && condiciones.push(condicion);
        if (f.busqueda) agregar(condicionDeTexto(f.busqueda, [Prisma.sql`c.razon_social`, CUIT_SQL]));
        if (f.ciudad) agregar(condicionDeTexto(f.ciudad, [Prisma.sql`c.ciudad`]));
        if (f.situacion === "con_deuda") agregar(Prisma.sql`c.saldo < 0`);
        if (f.situacion === "al_dia") agregar(Prisma.sql`c.saldo >= 0`);

        const orden = {
          nombre: Prisma.sql`c.razon_social ASC`,
          mayor_deuda: Prisma.sql`c.saldo ASC`,
          mayor_saldo: Prisma.sql`c.saldo DESC`,
        }[f.orden ?? (f.situacion === "con_deuda" ? "mayor_deuda" : "nombre")];
        const origen = Prisma.sql`FROM "Cuentas_corrientes" c ${unir(condiciones)}`;

        const [[totales], filas] = await Promise.all([
          prisma.$queryRaw<{ total: bigint; deuda: Prisma.Decimal | null }[]>(
            Prisma.sql`SELECT COUNT(*) AS total, SUM(-c.saldo) FILTER (WHERE c.saldo < 0) AS deuda ${origen}`,
          ),
          prisma.$queryRaw<
            {
              id: number;
              nombre: string;
              cuit: string | null;
              telefono: string | null;
              email: string | null;
              ciudad: string | null;
              saldo: Prisma.Decimal;
            }[]
          >(Prisma.sql`
            SELECT c.id, c.razon_social AS nombre, c.cuit, c.telefono, c.email, c.ciudad, c.saldo
            ${origen}
            ORDER BY ${orden}, c.id
            LIMIT ${f.limite ?? LIMITE_POR_DEFECTO}`),
        ]);

        return {
          deudaTotal: pesos(totales.deuda),
          ...conTotal(
            Number(totales.total),
            filas.map((c) => {
              const saldo = Number(c.saldo);
              return compactar({
                id: c.id,
                nombre: c.nombre,
                situacion: saldo < 0 ? "Deudor" : "Al Día",
                debe: saldo < 0 ? pesos(-saldo) : null,
                saldoAFavor: saldo > 0 ? pesos(saldo) : null,
                cuit: c.cuit,
                telefono: c.telefono,
                email: c.email,
                ciudad: c.ciudad,
                enlace: `/cuentas-corrientes/${c.id}`,
              });
            }),
          ),
        };
      }),
    }),

    movimientosCliente: tool({
      description:
        "Últimos movimientos (compras y pagos) de la cuenta corriente de un cliente. Primero conseguí su id con buscarClientes.",
      inputSchema: z.object({ clienteId: z.number().int(), limite }),
      execute: segura("movimientosCliente", async ({ clienteId, limite: cantidad }) => {
        const cliente = await prisma.cuenta_corriente.findUnique({
          where: { id: clienteId },
          select: {
            nombre: true,
            saldo: true,
            _count: { select: { movimientos: true } },
            movimientos: {
              orderBy: { fecha: "desc" },
              take: cantidad ?? LIMITE_POR_DEFECTO,
              select: { fecha: true, descripcion: true, monto: true, tipo: true },
            },
          },
        });
        if (!cliente) return { error: `No existe un cliente con id ${clienteId}.` };

        const saldo = Number(cliente.saldo);
        return {
          cliente: cliente.nombre,
          situacion: saldo < 0 ? `Debe ${pesos(-saldo)}` : `Al día, saldo a favor ${pesos(saldo)}`,
          ...conTotal(
            cliente._count.movimientos,
            cliente.movimientos.map((m) => ({
              fecha: formatearFechaHora(m.fecha),
              descripcion: m.descripcion,
              tipo: m.tipo === "CREDITO" ? "Pago o crédito" : "Compra o débito",
              monto: pesos(m.monto),
            })),
          ),
          enlace: `/cuentas-corrientes/${clienteId}`,
        };
      }),
    }),

    buscarProveedores: tool({
      description: "Proveedores con sus datos de contacto y cuántos productos tiene cada uno en el inventario.",
      inputSchema: z.object({
        busqueda: z.string().optional().describe("Razón social, código, persona de contacto, teléfono o email."),
        estado: z.enum(["activos", "inactivos"]).optional(),
        limite,
      }),
      execute: segura("buscarProveedores", async (f) => {
        const condiciones: Prisma.Sql[] = [];
        if (f.busqueda) {
          const texto = condicionDeTexto(f.busqueda, [
            Prisma.sql`pr."razonSocial"`,
            Prisma.sql`pr.codigo`,
            Prisma.sql`pr.contacto`,
            Prisma.sql`pr.telefono`,
            Prisma.sql`pr.email`,
          ]);
          if (texto) condiciones.push(texto);
        }
        if (f.estado) condiciones.push(Prisma.sql`pr.activo = ${f.estado === "activos"}`);
        const origen = Prisma.sql`FROM proveedores pr ${unir(condiciones)}`;

        const [total, filas] = await Promise.all([
          contar(Prisma.sql`SELECT COUNT(*) AS total ${origen}`),
          prisma.$queryRaw<
            {
              id: number;
              codigo: string;
              razonSocial: string;
              contacto: string | null;
              telefono: string | null;
              email: string | null;
              activo: boolean;
              productos: bigint;
            }[]
          >(Prisma.sql`
            SELECT pr.id, pr.codigo, pr."razonSocial", pr.contacto, pr.telefono, pr.email, pr.activo,
                   (SELECT COUNT(*) FROM productos p WHERE p.codigo_proveedor = pr.codigo) AS productos
            ${origen}
            ORDER BY pr."razonSocial", pr.id
            LIMIT ${f.limite ?? LIMITE_POR_DEFECTO}`),
        ]);

        return conTotal(
          total,
          filas.map(({ id, activo, productos, ...p }) =>
            compactar({
              ...p,
              estado: activo ? "Activo" : "Inactivo",
              productos: Number(productos),
              enlace: `/proveedores/${id}`,
            }),
          ),
        );
      }),
    }),

    buscarPromociones: tool({
      description: "Promociones con precio, fechas y los productos que incluyen.",
      inputSchema: z.object({
        busqueda: z.string().optional().describe("Palabras del nombre o la descripción de la promoción."),
        producto: z.string().optional().describe("Solo promociones que incluyan este producto."),
        estado: z.enum(["activas", "programadas", "vencidas"]).optional(),
        limite,
      }),
      execute: segura("buscarPromociones", async (f) => {
        const hoy = hoyComoFecha(); // el último día de la promo todavía vale
        const where: Prisma.PromocionWhereInput = { AND: [] };
        const filtros = where.AND as Prisma.PromocionWhereInput[];
        if (f.estado === "activas") filtros.push(filtroActivas(hoy));
        if (f.estado === "programadas") filtros.push({ activo: true, fechaInicio: { gt: hoy } });
        if (f.estado === "vencidas") filtros.push({ fechaFin: { lt: hoy } });

        const texto = f.busqueda && condicionDeTexto(f.busqueda, [Prisma.sql`pm.nombre`, Prisma.sql`pm.descripcion`]);
        const producto = f.producto && condicionDeTexto(f.producto, [Prisma.sql`p.nombre_producto`, Prisma.sql`p.codigo_barra`]);
        if (texto) {
          const ids = await prisma.$queryRaw<{ id: number }[]>(Prisma.sql`SELECT pm.id FROM promociones pm WHERE ${texto}`);
          filtros.push({ id: { in: ids.map((x) => x.id) } });
        }
        if (producto) {
          const ids = await prisma.$queryRaw<{ id: number }[]>(Prisma.sql`
            SELECT DISTINCT pp."promocionId" AS id
            FROM promocion_productos pp JOIN productos p ON p.id_producto = pp."productoId"
            WHERE ${producto}`);
          filtros.push({ id: { in: ids.map((x) => x.id) } });
        }

        const [total, filas] = await Promise.all([
          prisma.promocion.count({ where }),
          prisma.promocion.findMany({
            where,
            orderBy: [{ fechaFin: "desc" }, { id: "desc" }],
            take: f.limite ?? LIMITE_POR_DEFECTO,
            select: {
              id: true,
              nombre: true,
              descripcion: true,
              precio: true,
              activo: true,
              fechaInicio: true,
              fechaFin: true,
              items: { select: { cantidad: true, producto: { select: { nombre: true, esPorPeso: true } } } },
            },
          }),
        ]);

        return conTotal(
          total,
          filas.map((p) =>
            compactar({
              nombre: p.nombre,
              descripcion: p.descripcion,
              precio: pesos(p.precio),
              estado:
                p.fechaFin < hoy ? "Vencida" : !p.activo ? "Inactiva" : p.fechaInicio > hoy ? "Programada" : "Activa",
              desde: formatearSoloFecha(p.fechaInicio),
              hasta: formatearSoloFecha(p.fechaFin),
              productos: p.items
                .map((i) => `${cantidadConUnidad(i.cantidad, i.producto.esPorPeso)} de ${i.producto.nombre}`)
                .join(", "),
              enlace: `/promociones/${p.id}`,
            }),
          ),
        );
      }),
    }),
  };

  const soloAdministracion = {
    rankingProductos: tool({
      description:
        "Productos más o menos vendidos de un período, por cantidad o por facturación. También sirve para encontrar productos con stock que no se venden.",
      inputSchema: z.object({
        ...camposDeFecha,
        criterio: z.enum(["cantidad", "facturacion"]).describe("Ordenar por cantidad vendida o por plata facturada."),
        orden: z.enum(["mas_vendidos", "menos_vendidos", "sin_ventas"]).optional(),
        categoria: z.string().optional(),
        limite,
      }),
      execute: segura("rankingProductos", async (f) => {
        const rango = resolverRango(f, "ultimos_30_dias");
        if ("error" in rango) return rango;
        const categoria = f.categoria ? condicionDeTexto(f.categoria, [Prisma.sql`p.tipo_producto`]) : null;
        const cantidad = f.limite ?? 10;

        if (f.orden === "sin_ventas") {
          const condiciones = [
            Prisma.sql`p.stock_inicial > 0`,
            Prisma.sql`NOT EXISTS (
              SELECT 1 FROM detalle_ventas d JOIN ventas v ON v.id = d."ventaId"
              ${unir([Prisma.sql`d."productoId" = p.id_producto`, ...condicionesDeFecha(rango)])})`,
            ...(categoria ? [categoria] : []),
          ];
          const [total, filas] = await Promise.all([
            contar(Prisma.sql`SELECT COUNT(*) AS total FROM productos p ${unir(condiciones)}`),
            prisma.$queryRaw<{ id: number; nombre: string; stock: number; esPorPeso: boolean }[]>(Prisma.sql`
              SELECT p.id_producto AS id, p.nombre_producto AS nombre, p.stock_inicial AS stock, p."esPorPeso"
              FROM productos p ${unir(condiciones)}
              ORDER BY p.stock_inicial DESC, p.id_producto LIMIT ${cantidad}`),
          ]);
          return {
            periodo: describirRango(rango),
            ...conTotal(
              total,
              filas.map((p) => ({
                nombre: p.nombre,
                stock: cantidadConUnidad(p.stock, p.esPorPeso),
                enlace: `/inventario/detalles-producto/${p.id}`,
              })),
            ),
          };
        }

        // Igual que en estadisticas.ts: lo vendido por peso está en gramos y se pasa a kilos.
        const vendido = Prisma.sql`SUM(d.cantidad) / CASE WHEN p."esPorPeso" THEN 1000 ELSE 1 END`;
        const facturado = Prisma.sql`SUM(d.cantidad * d."precioUnit") / CASE WHEN p."esPorPeso" THEN 1000 ELSE 1 END`;
        const metrica = f.criterio === "facturacion" ? facturado : vendido;
        const sentido = f.orden === "menos_vendidos" ? Prisma.sql`ASC` : Prisma.sql`DESC`;

        const filas = await prisma.$queryRaw<
          { id: number; nombre: string; esPorPeso: boolean; vendido: Prisma.Decimal; facturado: Prisma.Decimal; ventas: bigint }[]
        >(Prisma.sql`
          SELECT p.id_producto AS id, p.nombre_producto AS nombre, p."esPorPeso",
                 ${vendido} AS vendido, ${facturado} AS facturado, COUNT(DISTINCT v.id) AS ventas
          FROM detalle_ventas d
          JOIN ventas v ON v.id = d."ventaId"
          JOIN productos p ON p.id_producto = d."productoId"
          ${unir([...condicionesDeFecha(rango), ...(categoria ? [categoria] : [])])}
          GROUP BY p.id_producto
          ORDER BY ${metrica} ${sentido}, p.id_producto
          LIMIT ${cantidad}`);

        return {
          periodo: describirRango(rango),
          ordenadoPor: f.criterio,
          resultados: filas.map((p, i) => ({
            puesto: i + 1,
            nombre: p.nombre,
            vendido: `${formatoNumero.format(Number(p.vendido))} ${p.esPorPeso ? "kg" : "u."}`,
            facturado: pesos(p.facturado),
            enVentas: Number(p.ventas),
            enlace: `/inventario/detalles-producto/${p.id}`,
          })),
        };
      }),
    }),

    analizarVentas: tool({
      description:
        "Facturación agrupada para ver evolución o comparar: por día, semana, mes, día de la semana, hora, vendedor, cliente o categoría.",
      inputSchema: z.object({
        ...camposDeFecha,
        agruparPor: z.enum(["dia", "semana", "mes", "dia_de_la_semana", "hora", "vendedor", "cliente", "categoria"]),
      }),
      execute: segura("analizarVentas", async (f) => {
        const rango = resolverRango(f, "ultimos_30_dias");
        if ("error" in rango) return rango;
        const donde = unir(condicionesDeFecha(rango));
        type Grupo = { grupo: string; ventas: bigint; total: Prisma.Decimal; aclaracion?: string | null };

        let grupos: Grupo[];
        if (f.agruparPor === "categoria") {
          grupos = await prisma.$queryRaw<Grupo[]>(Prisma.sql`
            SELECT COALESCE(NULLIF(p.tipo_producto, ''), 'Sin categoría') AS grupo,
                   COUNT(DISTINCT v.id) AS ventas,
                   SUM(d.cantidad * d."precioUnit" / CASE WHEN p."esPorPeso" THEN 1000 ELSE 1 END) AS total
            FROM detalle_ventas d
            JOIN ventas v ON v.id = d."ventaId"
            JOIN productos p ON p.id_producto = d."productoId"
            ${donde} GROUP BY 1 ORDER BY total DESC LIMIT ${LIMITE_MAXIMO}`);
        } else {
          // Domingo a sábado, como en la página de Estadísticas.
          const semana = Prisma.sql`(date_trunc('day', ${FECHA_LOCAL}) - EXTRACT(DOW FROM ${FECHA_LOCAL})::int * INTERVAL '1 day')`;
          const porTotal = Prisma.sql`total DESC`;
          const { grupo, orden, aclaracion } = {
            dia: { grupo: Prisma.sql`to_char(${FECHA_LOCAL}, 'YYYY-MM-DD')`, orden: Prisma.sql`grupo DESC` },
            semana: { grupo: Prisma.sql`to_char(${semana}, 'YYYY-MM-DD')`, orden: Prisma.sql`grupo DESC` },
            mes: { grupo: Prisma.sql`to_char(${FECHA_LOCAL}, 'YYYY-MM')`, orden: Prisma.sql`grupo DESC` },
            dia_de_la_semana: { grupo: Prisma.sql`EXTRACT(DOW FROM ${FECHA_LOCAL})::int::text`, orden: porTotal },
            hora: { grupo: Prisma.sql`to_char(${FECHA_LOCAL}, 'HH24')`, orden: porTotal },
            // Puede haber dos personas con el mismo nombre: se agrupa también por un dato único.
            vendedor: { grupo: VENDEDOR_SQL, orden: porTotal, aclaracion: Prisma.sql`u.username` },
            cliente: { grupo: Prisma.sql`COALESCE(c.razon_social, 'Consumidor Final')`, orden: porTotal, aclaracion: Prisma.sql`COALESCE(c.cuit, c.id::text)` },
          }[f.agruparPor] as { grupo: Prisma.Sql; orden: Prisma.Sql; aclaracion?: Prisma.Sql };

          grupos = await prisma.$queryRaw<Grupo[]>(Prisma.sql`
            SELECT ${grupo} AS grupo, ${aclaracion ?? Prisma.sql`NULL::text`} AS aclaracion,
                   COUNT(*) AS ventas, SUM(v.total) AS total
            FROM ventas v
            LEFT JOIN users u ON u.id = v."userId"
            LEFT JOIN "Cuentas_corrientes" c ON c.id = v."cuentaCorrienteId"
            ${donde} GROUP BY 1, 2 ORDER BY ${orden} LIMIT ${LIMITE_MAXIMO}`);
        }

        const repetidos = (grupo: string) => grupos.filter((g) => g.grupo === grupo).length > 1;
        const dias = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
        const etiqueta = (grupo: string) => {
          if (f.agruparPor === "dia_de_la_semana") return dias[Number(grupo)];
          if (f.agruparPor === "hora") return `${grupo}:00 a ${grupo}:59`;
          if (f.agruparPor === "semana") return `Semana del ${grupo.split("-").reverse().join("/")}`;
          if (f.agruparPor === "dia" || f.agruparPor === "mes") return grupo.split("-").reverse().join("/");
          return grupo;
        };

        return {
          periodo: describirRango(rango),
          agrupadoPor: f.agruparPor,
          ...(grupos.length === LIMITE_MAXIMO && { aviso: `Se muestran solo los primeros ${LIMITE_MAXIMO} grupos.` }),
          resultados: grupos.map((g) => ({
            grupo: repetidos(g.grupo) && g.aclaracion ? `${g.grupo} (${g.aclaracion})` : etiqueta(g.grupo),
            ventas: Number(g.ventas),
            facturado: pesos(g.total),
          })),
        };
      }),
    }),
  };

  return esAdmin ? { ...comunes, ...soloAdministracion } : comunes;
}

/** Las que se muestran como "Activa" en el listado de promociones. */
function filtroActivas(hoy: Date): Prisma.PromocionWhereInput {
  return { activo: true, fechaInicio: { lte: hoy }, fechaFin: { gte: hoy } };
}
