import { sesionDePagina } from "@/lib/permisos";
import { redirect } from "next/navigation";
import EditUserForm from "./EditUserForm";
import { prisma } from "@/lib/prisma";
import { DATOS_PUBLICOS } from "@/lib/usuario-publico";

export const metadata = {
  title: "Editar Usuario | GestionAR",
};

export default async function EditarEmpleadoPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await sesionDePagina();
  const awaitedParams = await params;

  const userId = parseInt(awaitedParams.id, 10);
  if (isNaN(userId)) redirect("/");

  const userToEdit = await prisma.user.findUnique({
    where: { id: userId },
    select: DATOS_PUBLICOS,
  });

  if (!userToEdit) redirect("/");

  // Prevent ADMIN from editing SUPERADMIN
  if (userToEdit.role === "SUPERADMIN" && session.role !== "SUPERADMIN") {
    redirect("/empleados");
  }

  // Un administrador edita solo a los usuarios que creó él, o a sí mismo. updateUser() exige lo mismo.
  if (session.role === "ADMIN" && userToEdit.createdById !== session.userId && userToEdit.id !== session.userId) {
    redirect("/empleados");
  }
  if (session.role === "EMPLEADO" && userToEdit.id !== session.userId) redirect("/");

  return <EditUserForm userToEdit={userToEdit} currentUserRole={session.role} currentUserId={session.userId} />;
}
