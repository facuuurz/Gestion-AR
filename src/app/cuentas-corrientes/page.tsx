import CuentasClient from "@/app/cuentas-corrientes/CuentasClient";
import { sesionDePagina } from "@/lib/permisos";

export default async function Page() {
  await sesionDePagina();
  return <CuentasClient />;
}
