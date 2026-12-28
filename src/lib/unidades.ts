// Reglas de cantidades y precios. Los productos por peso guardan el stock y las cantidades en
// GRAMOS y el precio POR KILO: toda cuenta de plata tiene que pasar por acá.

export const STOCK_BAJO_UNIDADES = 20;
export const STOCK_BAJO_GRAMOS = 1000;

const redondear = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Lo que cuesta esa cantidad, redondeado a centavos. */
export const importe = (precio: number, cantidad: number, esPorPeso?: boolean | null) =>
  redondear((precio * cantidad) / (esPorPeso ? 1000 : 1));

const formatoNumero = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });

/** "12 u.", "850 g" o "1,5 kg". */
export function cantidadConUnidad(cantidad: number, esPorPeso?: boolean | null): string {
  if (!esPorPeso) return `${formatoNumero.format(cantidad)} u.`;
  return Math.abs(cantidad) >= 1000
    ? `${formatoNumero.format(cantidad / 1000)} kg`
    : `${formatoNumero.format(cantidad)} g`;
}

export const umbralStockBajo = (esPorPeso?: boolean | null) => (esPorPeso ? STOCK_BAJO_GRAMOS : STOCK_BAJO_UNIDADES);

export const tieneStockBajo = (stock: number, esPorPeso?: boolean | null) => stock <= umbralStockBajo(esPorPeso);

/** Filtro de Prisma para "queda poco": hasta 20 unidades o 1 kg, sin contar los agotados. */
export const FILTRO_STOCK_BAJO = {
  OR: [
    { esPorPeso: false, stock: { gt: 0, lte: STOCK_BAJO_UNIDADES } },
    { esPorPeso: true, stock: { gt: 0, lte: STOCK_BAJO_GRAMOS } },
  ],
};

const formatoPesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

export const pesos = (valor: unknown) => formatoPesos.format(Number(valor ?? 0));
