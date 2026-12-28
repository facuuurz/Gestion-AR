import { prisma } from "@/lib/prisma";

/** Arma el backup completo, sin usuarios ni contraseñas. No tiene control de permisos propio. */
export async function armarBackup() {
  const [productos, proveedores, promociones, clientes, ventas, categorias, movimientos] = await Promise.all([
    prisma.producto.findMany(),
    prisma.proveedor.findMany(),
    prisma.promocion.findMany({ include: { items: true } }),
    prisma.cuenta_corriente.findMany(),
    prisma.venta.findMany({ include: { detalles: true } }),
    prisma.categoria.findMany(),
    prisma.movimiento.findMany(),
  ]);
  return JSON.stringify({
    fechaBackup: new Date().toISOString(),
    datos: { productos, proveedores, promociones, clientes, ventas, categorias, movimientos },
  });
}
