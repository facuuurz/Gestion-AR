import PromocionesClient from "@/app/promociones/PromocionesClient";
import { sesionDePagina } from "@/lib/permisos";

export default async function Page() {
  await sesionDePagina();
  return <PromocionesClient />;
}
