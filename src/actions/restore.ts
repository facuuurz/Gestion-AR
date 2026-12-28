"use server";

import { prisma } from "@/lib/prisma";
import { SinPermiso, exigirAdmin } from "@/lib/permisos";
import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";

export async function restoreFromBackup(jsonContent: string) {
  try {
    await exigirAdmin();
    let parsedData;
    try {
      parsedData = JSON.parse(jsonContent);
    } catch {
      return { success: false, message: "El archivo no es un backup de GestionAR. No se cambió nada." };
    }

    // Se revisa antes de borrar: con un archivo vacío o de otra cosa se perdería todo.
    const secciones = ["productos", "proveedores", "promociones", "clientes", "ventas", "categorias", "movimientos"];
    if (!secciones.every((s) => Array.isArray(parsedData?.datos?.[s]))) {
      return { success: false, message: "El archivo no es un backup de GestionAR. No se cambió nada." };
    }

    // Los usuarios no se restauran nunca: los backups del sistema no los incluyen, y aceptarlos
    // permitiría meter un administrador nuevo desde un archivo modificado.
    const { productos, proveedores, promociones, clientes, ventas, categorias, movimientos } = parsedData.datos;

    logger.info("Iniciando proceso de restauración...");

    await prisma.$transaction(async (tx) => {
      // 1. Borrar datos actuales en orden inverso a sus dependencias
      // DetalleVenta y Venta
      await tx.detalleVenta.deleteMany({});
      await tx.venta.deleteMany({});
      
      // PromocionProducto y Promocion
      await tx.promocionProducto.deleteMany({});
      await tx.promocion.deleteMany({});

      // Productos, Proveedores, Movimientos y Clientes (Cuenta_corriente)
      await tx.producto.deleteMany({});
      await tx.categoria.deleteMany({});
      await tx.proveedor.deleteMany({});
      await tx.movimiento.deleteMany({});
      await tx.cuenta_corriente.deleteMany({});

      // 2. Insertar los datos del backup, respetando el orden de las dependencias
      // Proveedores
      if (proveedores && proveedores.length > 0) {
        await tx.proveedor.createMany({ data: proveedores, skipDuplicates: true });
        await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"proveedores"', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM "proveedores";`);
      }

      // Clientes (Cuenta_corriente)
      if (clientes && clientes.length > 0) {
        // En el schema, Cuenta_corriente -> @map("Cuentas_corrientes")
        await tx.cuenta_corriente.createMany({ data: clientes, skipDuplicates: true });
        await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"Cuentas_corrientes"', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM "Cuentas_corrientes";`);
      }

      // Movimientos
      if (movimientos && movimientos.length > 0) {
        await tx.movimiento.createMany({ data: movimientos, skipDuplicates: true });
        await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"movimientos"', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM "movimientos";`);
      }

      // Categorias
      if (categorias && categorias.length > 0) {
        await tx.categoria.createMany({ data: categorias, skipDuplicates: true });
        await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"Categoria"', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM "Categoria";`);
      }

      // Productos
      if (productos && productos.length > 0) {
        await tx.producto.createMany({ data: productos, skipDuplicates: true });
        await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"productos"', 'id_producto'), coalesce(max(id_producto), 1), max(id_producto) IS NOT null) FROM "productos";`);
      }

      // Promociones
      if (promociones && promociones.length > 0) {
        const promosToInsert = promociones.map((p: any) => {
          const temp = { ...p };
          delete temp.items; // Remover items array
          return temp;
        });

        await tx.promocion.createMany({ data: promosToInsert, skipDuplicates: true });
        await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"promociones"', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM "promociones";`);

        // Promocion Productos (items)
        const promoItems = promociones.flatMap((p: any) => p.items || []);
        if (promoItems.length > 0) {
          await tx.promocionProducto.createMany({ data: promoItems, skipDuplicates: true });
        }
      }

      // Ventas y Detalles
      if (ventas && ventas.length > 0) {
        // Un vendedor que ya no existe haría fallar toda la restauración.
        const vendedores = new Set((await tx.user.findMany({ select: { id: true } })).map((u) => u.id));
        const ventasToInsert = ventas.map((v: any) => {
          const temp = { ...v, userId: vendedores.has(v.userId) ? v.userId : null };
          delete temp.detalles; // Remover detalles array
          return temp;
        });

        await tx.venta.createMany({ data: ventasToInsert, skipDuplicates: true });
        await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"ventas"', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM "ventas";`);

        const detalles = ventas.flatMap((v: any) => v.detalles || []);
        if (detalles.length > 0) {
          await tx.detalleVenta.createMany({ data: detalles, skipDuplicates: true });
          await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"detalle_ventas"', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM "detalle_ventas";`);
        }
      }
    }, { timeout: 50_000, maxWait: 10_000 });

    revalidatePath("/", "layout");
    logger.info("Restauración completada con éxito");
    return { success: true, message: "Base de datos restaurada correctamente." };
  } catch (error) {
    logger.error({ err: error }, "Fallo al intentar restaurar el backup");
    return { success: false, message: error instanceof SinPermiso ? error.message : "No se pudo restaurar. Tus datos quedaron como estaban." };
  }
}
