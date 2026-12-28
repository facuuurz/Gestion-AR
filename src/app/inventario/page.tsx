import { obtenerCategorias } from "@/actions/ventas";
import InventarioClient from "@/app/inventario/InventarioClient";
import { esAdministrador, sesionDePagina } from "@/lib/permisos";

export default async function InventarioPage() {
  const [session, categorias] = await Promise.all([sesionDePagina(), obtenerCategorias()]);
  return <InventarioClient isAdmin={esAdministrador(session)} categorias={categorias} />;
}
