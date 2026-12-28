"use server";

import { prisma } from "@/lib/prisma";
import { exigirSesion } from "@/lib/permisos";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { hoyComoFecha } from "@/lib/fechas";
import { logger } from "@/lib/logger";
import { FILTRO_STOCK_BAJO, cantidadConUnidad, tieneStockBajo } from "@/lib/unidades";
import { createNotification } from "@/lib/notifications";
import { getSession } from "@/lib/session";

// ----------------------------------------------------------------------
// 1. ESQUEMA DE VALIDACIÓN Y TIPOS
// ----------------------------------------------------------------------

const productoSchema = z.object({
  nombre: z.string()
    .min(1, "El nombre es obligatorio")
    .max(50, "El nombre no puede tener más de 50 caracteres"),

  codigoBarra: z.string()
    .min(1, "El código de barra es obligatorio")
    .max(50, "El código de barra no puede tener más de 50 caracteres")
    .regex(/^\d+$/, "El código de barra solo puede contener números"),

  proveedor: z.string()
    .min(1, "El código de proveedor es obligatorio")
    .max(20, "El proveedor no puede tener más de 20 caracteres"),

  tipo: z.string()
    .min(1, "Seleccione un tipo válido")
    .regex(/^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s]+$/, "El tipo solo puede contener letras y espacios"),

  stock: z.coerce
    .number({ message: "El stock debe ser un número" })
    .int("El stock debe ser un número entero")
    .min(0, "El stock no puede ser negativo"),

  precio: z.coerce
    .number({ message: "El precio debe ser un número válido" })
    .min(0.01, "El precio debe ser mayor a 0"),

  descripcion: z.string().max(200, "Máximo 200 caracteres").optional(),
  fechaVencimiento: z.string().optional().nullable(),
  esPorPeso: z.coerce.boolean().optional(),
});

export type State = {
  errors?: {
    nombre?: string[];
    codigoBarra?: string[];
    proveedor?: string[];
    tipo?: string[];
    stock?: string[];
    precio?: string[];
    descripcion?: string[];
    fechaVencimiento?: string[];
  };
  message?: string | null;
  payload?: any;
  success?: boolean;
};

// ----------------------------------------------------------------------
// 2. CREAR PRODUCTO
// ----------------------------------------------------------------------

export async function crearProducto(prevState: State, formData: FormData): Promise<State> {
  const session = await getSession();
  if (!session || session.role === "EMPLEADO") {
    return { message: "Acceso denegado. No tenés permisos.", payload: Object.fromEntries(formData.entries()) };
  }

  const rawEsPorPeso = formData.get("esPorPeso");
  const esPorPesoBoolean = rawEsPorPeso === "on" || rawEsPorPeso === "true";

  const rawData = {
    nombre: formData.get("nombre"),
    codigoBarra: formData.get("codigoBarra"),
    proveedor: formData.get("proveedor"),
    tipo: formData.get("tipo"),
    stock: formData.get("stock"),
    precio: formData.get("precio"),
    descripcion: formData.get("descripcion"),
    fechaVencimiento: formData.get("fechaVencimiento"),
    esPorPeso: esPorPesoBoolean,
  };

  const validatedFields = productoSchema.safeParse(rawData);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
      message: "Faltan campos requeridos. Revisa el formulario.",
      payload: Object.fromEntries(formData.entries()),
    };
  }

  const { nombre, codigoBarra, proveedor, tipo, stock, precio, descripcion, fechaVencimiento, esPorPeso } = validatedFields.data;

  // VERIFICAR PROVEEDOR
  const proveedorExiste = await prisma.proveedor.findUnique({
    where: { codigo: proveedor }
  });

  if (!proveedorExiste) {
    return {
      errors: { proveedor: ["El proveedor ingresado no existe en el sistema."] },
      message: "El proveedor ingresado no existe. Por favor, regístrelo primero o verifique el código.",
      payload: Object.fromEntries(formData.entries()),
    };
  }

  try {
    const fechaFinal = fechaVencimiento ? new Date(fechaVencimiento) : null;

    const nuevoProducto = await prisma.producto.create({
      data: {
        nombre,
        codigoBarra,
        proveedor,
        tipo,
        stock,
        precio,
        descripcion: descripcion || "",
        fechaVencimiento: fechaFinal,
        esPorPeso: esPorPeso || false,
      },
    });

    logger.info({ productoId: nuevoProducto.id, nombre, codigoBarra }, "Producto creado exitosamente");

    createNotification(
      ["SUPERADMIN", "ADMIN"],
      "PRODUCT_CREATED",
      `Se agregó el nuevo producto "${nombre}" al inventario.`,
      `/inventario/detalles-producto/${nuevoProducto.id}`
    ).catch(console.error);

  } catch (error) {
    logger.error({ err: error, payload: rawData }, "Error crítico de base de datos al intentar crear un producto");
    return {
      message: "Error al guardar en la base de datos.",
      payload: Object.fromEntries(formData.entries()),
    };
  }

  revalidatePath("/inventario");
  return { success: true, message: "Producto creado correctamente" };
}

// ----------------------------------------------------------------------
// 3. ACTUALIZAR PRODUCTO
// ----------------------------------------------------------------------

export async function actualizarProducto(prevState: State, formData: FormData): Promise<State> {
  const session = await getSession();
  if (!session || session.role === "EMPLEADO") {
    return { message: "Acceso denegado. No tenés permisos.", payload: Object.fromEntries(formData.entries()) };
  }
  const id = parseInt(formData.get("id") as string);

  const rawEsPorPeso = formData.get("esPorPeso");
  const esPorPesoBoolean = rawEsPorPeso === "on" || rawEsPorPeso === "true";

  const rawData = {
    nombre: formData.get("nombre"),
    codigoBarra: formData.get("codigoBarra"),
    proveedor: formData.get("proveedor"),
    tipo: formData.get("tipo"),
    stock: formData.get("stock"),
    precio: formData.get("precio"),
    descripcion: formData.get("descripcion"),
    fechaVencimiento: formData.get("fechaVencimiento"),
    esPorPeso: esPorPesoBoolean,
  };

  const validatedFields = productoSchema.safeParse(rawData);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
      message: "Error de validación. Revisa los campos marcados.",
      payload: Object.fromEntries(formData.entries()),
    };
  }

  const { nombre, codigoBarra, proveedor, tipo, stock, precio, descripcion, fechaVencimiento, esPorPeso } = validatedFields.data;

  // VERIFICAR PROVEEDOR
  const proveedorExiste = await prisma.proveedor.findUnique({
    where: { codigo: proveedor }
  });

  if (!proveedorExiste) {
    return {
      errors: { proveedor: ["El proveedor ingresado no existe en el sistema."] },
      message: "El proveedor ingresado no existe. Por favor, regístrelo primero o verifique el código.",
      payload: Object.fromEntries(formData.entries()),
    };
  }

  try {
    const prevProduct = await prisma.producto.findUnique({ where: { id } });
    if (!prevProduct) return { message: "El producto ya no existe.", payload: Object.fromEntries(formData.entries()) };

    // Si hubo ventas con el formulario abierto, se suma o resta solo lo que cambió el usuario:
    // guardar el número completo devolvería al stock lo que ya se vendió.
    const stockAlAbrir = Number(formData.get("stockOriginal") ?? NaN);
    const cambio = Number.isInteger(stockAlAbrir) && prevProduct.esPorPeso === (esPorPeso || false) ? stock - stockAlAbrir : null;
    if (cambio !== null && prevProduct.stock + cambio < 0) {
      return {
        errors: { stock: [`Mientras editabas hubo ventas y ahora quedan ${cantidadConUnidad(prevProduct.stock, prevProduct.esPorPeso)}. Volvé a abrir el producto.`] },
        message: "El stock cambió mientras editabas.",
        payload: Object.fromEntries(formData.entries()),
      };
    }
    const fechaFinal = fechaVencimiento ? new Date(fechaVencimiento) : null;

    const updatedProducto = await prisma.producto.update({
      where: { id },
      data: {
        nombre,
        codigoBarra,
        stock: cambio === null ? stock : { increment: cambio },
        precio,
        tipo,
        proveedor,
        descripcion: descripcion || null,
        fechaVencimiento: fechaFinal,
        esPorPeso: esPorPeso || false,
      },
    });

    const porPeso = updatedProducto.esPorPeso;
    if (updatedProducto.stock === 0 && prevProduct.stock > 0) {
      createNotification(["SUPERADMIN", "ADMIN"], "STOCK_NONE", `El producto "${nombre}" ha sido editado y declarado sin stock.`, `/inventario/detalles-producto/${id}`).catch(console.error);
    } else if (updatedProducto.stock > 0 && tieneStockBajo(updatedProducto.stock, porPeso) && !tieneStockBajo(prevProduct.stock, prevProduct.esPorPeso)) {
      createNotification(["SUPERADMIN", "ADMIN"], "STOCK_LOW", `El stock del producto "${nombre}" ha sido reducido manualmente y queda poco (${cantidadConUnidad(updatedProducto.stock, porPeso)}).`, `/inventario/detalles-producto/${id}`).catch(console.error);
    }

    logger.info({ productoId: id, nombre, codigoBarra }, "Producto actualizado exitosamente");

  } catch (error) {
    logger.error({ err: error, productoId: id, payload: rawData }, "Error interno al actualizar producto en base de datos");
    return {
      message: "Error interno al actualizar la base de datos.",
      payload: Object.fromEntries(formData.entries()),
    };
  }

  revalidatePath("/inventario");
  return { success: true, message: "Producto actualizado correctamente" };
}

// ----------------------------------------------------------------------
// 4. OTRAS FUNCIONES
// ----------------------------------------------------------------------

export async function eliminarProducto(formData: FormData) {
  const session = await getSession();
  if (!session || session.role === "EMPLEADO") {
    throw new Error("Acceso denegado. No tenés permisos.");
  }
  const id = parseInt(formData.get("id") as string);
  try {
    const prod = await prisma.producto.findUnique({ where: { id }, include: { _count: { select: { detallesVenta: true, promociones: true } } } });

    // La promo quedaría sin ese producto pero al mismo precio.
    if (prod?._count.promociones) {
      return { error: `"${prod.nombre}" está en ${prod._count.promociones === 1 ? "una promoción" : "varias promociones"}. Sacalo de ahí antes de borrarlo.` };
    }

    // Borrarlo se llevaría también sus renglones de las ventas viejas.
    if (prod?._count.detallesVenta) {
      return { error: `"${prod.nombre}" ya tiene ventas registradas. Si lo borrás, se pierde ese historial. Para dejar de venderlo, poné el stock en 0.` };
    }

    await prisma.producto.delete({ where: { id } });

    if (prod) {
      const params = new URLSearchParams({
        nombre: prod.nombre,
        codigo: prod.codigoBarra,
        tipo: prod.tipo,
        precio: String(Number(prod.precio).toFixed(2)),
        proveedor: prod.proveedor,
        descripcion: prod.descripcion || "",
        esPorPeso: prod.esPorPeso ? "1" : "0",
      });
      createNotification(
        ["SUPERADMIN", "ADMIN"], 
        "PRODUCT_DELETED", 
        `El producto "${prod.nombre}" fue eliminado del inventario.`, 
        `/inventario/eliminado?${params.toString()}`
      ).catch(console.error);
    }

    logger.info({ productoId: id }, "Producto eliminado exitosamente");
  } catch (error) {
    logger.error({ err: error, productoId: id }, "Error al intentar eliminar un producto");
    throw new Error("No se pudo eliminar el producto.");
  }

  revalidatePath("/inventario");
  redirect("/inventario");
}

// DEFINICIÓN DE LOS FILTROS
interface ProductFilters {
  query?: string;
  category?: string;
  stockStatus?: string;
  priceMin?: string;
  priceMax?: string;
  sort?: string;
  page?: number;
}

const ITEMS_POR_PAGINA = 15;

export async function obtenerProductosDB(filters?: ProductFilters) {
  try {
    await exigirSesion();
    const where: Prisma.ProductoWhereInput = {};

    if (filters?.query) {
      const search = filters.query.trim();
      where.OR = [
        { nombre: { contains: search, mode: "insensitive" } },
        { codigoBarra: { contains: search, mode: "insensitive" } },
        { tipo: { contains: search, mode: "insensitive" } },
        { proveedor: { contains: search, mode: "insensitive" } },
      ];
    }

    if (filters?.category && filters.category !== "Todas") {
      where.tipo = { equals: filters.category, mode: "insensitive" };
    }

    if (filters?.stockStatus) {
      if (filters.stockStatus === "low") {
        where.AND = [FILTRO_STOCK_BAJO];
      } else if (filters.stockStatus === "none") {
        where.stock = { lte: 0 };
      } else if (filters.stockStatus === "expiring") {
        where.fechaVencimiento = { gte: hoyComoFecha(), lte: hoyComoFecha(new Date(), 30) };
      }
    }

    if (filters?.priceMin || filters?.priceMax) {
      where.precio = {};
      if (filters.priceMin) where.precio.gte = parseFloat(filters.priceMin);
      if (filters.priceMax) where.precio.lte = parseFloat(filters.priceMax);
    }

    let orderBy: Prisma.ProductoOrderByWithRelationInput[] = [];

    switch (filters?.sort) {
      case "nombre-asc": orderBy = [{ nombre: "asc" }]; break;
      case "stock-desc": orderBy = [{ stock: "desc" }]; break;
      case "stock-asc": orderBy = [{ stock: "asc" }]; break;
      case "precio-desc": orderBy = [{ precio: "desc" }]; break;
      case "precio-asc": orderBy = [{ precio: "asc" }]; break;
      case "vencimiento-asc": orderBy = [{ fechaVencimiento: "asc" }]; break;
      default: orderBy = [{ createdAt: "desc" }];
    }

    const page = filters?.page || 1;
    const skip = (page - 1) * ITEMS_POR_PAGINA;

    const [totalProductos, productos] = await Promise.all([
      prisma.producto.count({ where }),
      prisma.producto.findMany({ where, orderBy: [...orderBy, { id: "asc" }], skip, take: ITEMS_POR_PAGINA }),
    ]);

    return {
      productos: productos.map((p) => ({
        ...p,
        precio: Number(p.precio),
      })),
      totalPages: Math.ceil(totalProductos / ITEMS_POR_PAGINA) || 1
    };

  } catch (error) {
    logger.error({ err: error, filters }, "Error en consulta obtenerProductosDB");
    throw new Error("Error interno al conectarse con la base de datos.");
  }
}

export async function obtenerProductoPorId(id: number) {
  if (!id || typeof id !== 'number' || isNaN(id)) return null;
  try {
    await exigirSesion();
    const prod = await prisma.producto.findUnique({ where: { id } });
    if (!prod) {
      logger.warn({ productoId: id }, "Se intentó buscar un producto por ID pero no existe");
      return null;
    }
    return {
      ...prod,
      precio: Number(prod.precio)
    }
  } catch (error) {
    logger.error({ err: error, productoId: id }, "Error al obtener producto por ID");
    return null;
  }
}