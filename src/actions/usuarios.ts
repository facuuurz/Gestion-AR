"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { deleteSession, getSession } from "@/lib/session";
import { validatePasswordStrength } from "@/lib/passwordUtils";
import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { exigirSesion } from "@/lib/permisos";

const FOTO_VALIDA = /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i;
const FOTO_MAXIMA = 7_000_000; // 5 MB de imagen ocupan casi 7 MB en base64

const fotoInvalida = (foto: string) => foto !== "" && (foto.length > FOTO_MAXIMA || !FOTO_VALIDA.test(foto));

export async function updateProfilePicture(base64Image: string) {
  try {
    // Cada uno cambia solo su propia foto.
    const { userId } = await exigirSesion();
    if (fotoInvalida(base64Image)) return { success: false, error: "La imagen no es válida." };

    await prisma.user.update({
      where: { id: userId },
      data: { profilePicture: base64Image },
    });

    revalidatePath("/cuenta");
    return { success: true };
  } catch (error) {
    console.error("Error updating profile picture:", error);
    return { success: false, error: "No se pudo actualizar la foto de perfil" };
  }
}

export async function deleteUser(userId: number) {
  try {
    const session = await getSession();
    if (!session || (session.role !== "ADMIN" && session.role !== "SUPERADMIN")) {
      return { success: false, error: "No autorizado" };
    }

    const userToDelete = await prisma.user.findUnique({ where: { id: userId } });
    if (!userToDelete) {
      return { success: false, error: "Usuario no encontrado" };
    }

    if (userToDelete.role === "SUPERADMIN") {
      return { success: false, error: "No puedes eliminar a un SUPERADMIN" };
    }

    // Un ADMIN solo puede eliminar a los usuarios que  él mismo creó.
    // Un SUPERADMIN puede eliminar a cualquiera.
    if (session.role === "ADMIN" && userToDelete.createdById !== session.userId) {
      return { success: false, error: "Solo puedes eliminar usuarios creados por ti" };
    }

    await prisma.user.delete({
      where: { id: userId }
    });

    await createNotification(
      ["SUPERADMIN"],
      "USER_DELETED",
      `El usuario "${userToDelete.username}" ha sido eliminado.`,
      `/empleados/eliminado?nombre=${encodeURIComponent(userToDelete.name || userToDelete.username)}&email=${encodeURIComponent(userToDelete.email)}&role=${userToDelete.role}`
    );

    revalidatePath("/empleados");
    return { success: true };
  } catch (error) {
    console.error("Error deleting user:", error);
    return { success: false, error: "Error al eliminar usuario" };
  }
}

export async function updateUser(
  userId: number,
  name: string,
  email: string,
  role: string,
  dni?: string,
  cuit?: string,
  profilePicture?: string,
  username?: string,
  password?: string,
  currentPassword?: string,
  phone?: string,
  address?: string,
  localName?: string
) {
  try {
    const session = await getSession();
    if (!session) {
      return { success: false, error: "No autorizado" };
    }

    const isEmpleado = session.role === "EMPLEADO";

    // Un empleado puede editar solo sus propios datos.
    if (isEmpleado && userId !== session.userId) {
      return { success: false, error: "No autorizado" };
    }
    if (typeof name !== "string" || !name.trim() || typeof email !== "string" || !email.trim()) {
      return { success: false, error: "El nombre y el correo son obligatorios." };
    }

    const userToEdit = await prisma.user.findUnique({ where: { id: userId } });
    if (!userToEdit) {
      return { success: false, error: "Usuario no encontrado" };
    }

    // A SUPERADMIN cannot be demoted
    if (userToEdit.role === "SUPERADMIN" && role !== "SUPERADMIN") {
      return { success: false, error: "No se puede cambiar el rol de un SUPERADMIN" };
    }

    // Only SUPERADMIN can edit another SUPERADMIN
    if (userToEdit.role === "SUPERADMIN" && session.role !== "SUPERADMIN") {
      return { success: false, error: "Solo un SUPERADMIN puede editar a otro" };
    }

    // Versión demo: el Super Admin no se modifica. La pantalla ya lo avisa, pero hay que
    // frenarlo también acá porque esta función se puede llamar sin pasar por la pantalla.
    if (userToEdit.role === "SUPERADMIN") {
      return { success: false, error: "En la versión de prueba no se pueden cambiar los datos del Super Admin." };
    }

    // Nadie puede convertirse, ni convertir a otro, en Super Admin
    if (role !== "ADMIN" && role !== "EMPLEADO") {
      return { success: false, error: "El nivel de acceso no es válido." };
    }

    // Admins can only edit the users they created or themselves
    if (session.role === "ADMIN" && userToEdit.createdById !== session.userId && userToEdit.id !== session.userId) {
      return { success: false, error: "Solo puedes editar usuarios creados por ti" };
    }

    const fieldErrors: Record<string, string> = {};

    if (username && /\s/.test(username)) {
      return { success: false, error: "FIELD_ERRORS", fieldErrors: { username: "El nombre de usuario no puede contener espacios." } };
    }

    const [existingEmail, existingUsername, existingDni, existingCuit, existingPhone] = await Promise.all([
      prisma.user.findFirst({ where: { email: { equals: email.trim(), mode: 'insensitive' }, NOT: { id: userId } } }),
      username ? prisma.user.findFirst({ where: { username: { equals: username.trim(), mode: 'insensitive' }, NOT: { id: userId } } }) : null,
      (dni && dni.trim()) ? prisma.user.findFirst({ where: { dni: dni.trim(), NOT: { id: userId } } }) : null,
      (cuit && cuit.trim()) ? prisma.user.findFirst({ where: { cuit: cuit.trim(), NOT: { id: userId } } }) : null,
      (phone && phone.trim()) ? prisma.user.findFirst({ where: { phone, NOT: { id: userId } } }) : null,
    ]);

    if (existingEmail) fieldErrors.email = "El correo electrónico ya está en uso por otro usuario.";
    if (existingUsername) fieldErrors.username = "El nombre de usuario ya está en uso por otro usuario.";
    if (existingDni) fieldErrors.dni = "Ya existe un usuario con ese DNI.";
    if (existingCuit) fieldErrors.cuit = "Ya existe un usuario con ese CUIT / CUIL.";
    if (existingPhone) fieldErrors.phone = "Ya existe un usuario con ese Teléfono.";

    if (Object.keys(fieldErrors).length > 0) {
      return { success: false, error: "FIELD_ERRORS", fieldErrors };
    }

    let passwordHash = undefined;
    let requireRelogin = false;
    let reloginReason = "";
    
    if (profilePicture && fotoInvalida(profilePicture)) {
      return { success: false, error: "La imagen no es válida." };
    }

    if (password) {
      const formatError = validatePasswordStrength(password);
      if (formatError) return { success: false, error: "FIELD_ERRORS", fieldErrors: { password: formatError } };
      if (userToEdit.id === session.userId) {
        if (!currentPassword) {
          return { success: false, error: "Debes ingresar tu contraseña actual para poder cambiarla." };
        }
        const isMatch = await bcrypt.compare(currentPassword, userToEdit.passwordHash);
        if (!isMatch) {
          return { success: false, error: "La contraseña actual es incorrecta." };
        }
        requireRelogin = true;
        reloginReason = "Contraseña actualizada.";
      }
      passwordHash = await bcrypt.hash(password, 10);
    }

    if (userToEdit.id === session.userId && userToEdit.role !== role) {
      requireRelogin = true;
      reloginReason = reloginReason ? "Contraseña y permisos actualizados." : "Permisos actualizados.";
    }

    const updateData: any = {
      name: name.trim(),
      email: email.trim(),
      // EMPLEADO cannot change their own role or username - enforce server-side
      role: (isEmpleado && userId === session.userId) ? userToEdit.role : (role as any),
      dni: dni?.trim() || null,
      cuit: cuit?.trim() || null,
      phone: phone?.trim() || null,
      address: address?.trim() || null,
      localName: localName?.trim() || null,
    };

    if (username && !(isEmpleado && userId === session.userId)) updateData.username = username.trim();
    if (passwordHash) updateData.passwordHash = passwordHash;
    if (profilePicture !== undefined) updateData.profilePicture = profilePicture;

    await prisma.user.update({
      where: { id: userId },
      data: updateData
    });

    if (requireRelogin) {
      await deleteSession();
      return { success: true, requireRelogin: true, reloginReason };
    }

    revalidatePath("/empleados");
    revalidatePath(`/empleados/editar/${userId}`);
    return { success: true };

  } catch (error) {
    console.error("Error updating user:", error);
    return { success: false, error: "Error al actualizar los datos del usuario" };
  }
}
