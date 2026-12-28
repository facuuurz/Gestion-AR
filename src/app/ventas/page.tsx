import { sesionDePagina } from "@/lib/permisos";
import { obtenerPromociones } from "@/actions/promociones";
import { buscarProductosVenta, obtenerCategorias } from "@/actions/ventas";
import PantallaVenta, { type PromocionVenta } from "@/components/ventas/PantallaVenta";

export default async function VentasPage() {
  await sesionDePagina();
  const [productos, categorias, promociones] = await Promise.all([
    buscarProductosVenta(""),
    obtenerCategorias(),
    obtenerPromociones("", true),
  ]);

  return (
    <PantallaVenta
      productosIniciales={productos}
      categorias={categorias}
      promociones={promociones.promociones as PromocionVenta[]}
    />
  );
}
