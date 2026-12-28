import { sesionDePagina } from "@/lib/permisos";
import NewUserForm from "./NewUserForm";

export const metadata = {
  title: "Nuevo Empleado | GestionAR",
};

export default async function NuevoEmpleadoPage() {
  const session = await sesionDePagina("admin");

  return <NewUserForm currentUserRole={session.role} />;
}
