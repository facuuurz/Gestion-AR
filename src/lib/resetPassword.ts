"use server";

import bcrypt from "bcryptjs";
import { validatePasswordStrength } from "@/lib/passwordUtils";
import { prisma } from "@/lib/prisma";
import { usuarioDelToken } from "@/lib/token-recuperacion";

/** Verifica el token y actualiza la contraseña del usuario en la BD. */
export async function resetPassword(
  token: string,
  newPassword: string
): Promise<{ success?: boolean; message?: string; error?: string }> {
  try {
    // 1 y 2. Verificar el enlace y buscar al usuario
    const user = await usuarioDelToken(token);
    if (!user) return { error: "El enlace es inválido o ya fue utilizado." };

    // 3. Validar fortaleza
    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) return { error: strengthError };

    // 4. Verificar que no sea igual a la contraseña actual
    const isSameAsCurrent = await bcrypt.compare(newPassword, user.passwordHash);
    if (isSameAsCurrent) {
      return { error: "La nueva contraseña no puede ser igual a la contraseña actual." };
    }

    // 5. Verificar historial (últimas 5 contraseñas)
    for (const entry of user.passwordHistory) {
      const usedBefore = await bcrypt.compare(newPassword, entry.passwordHash);
      if (usedBefore) {
        return { error: "Ya usaste esta contraseña anteriormente. Por seguridad, elegí una diferente." };
      }
    }

    // 6. Guardar contraseña actual en historial antes de actualizar
    await prisma.passwordHistory.create({
      data: { userId: user.id, passwordHash: user.passwordHash },
    });

    // 7. Mantener solo las últimas 5 entradas en historial
    const historyEntries = await prisma.passwordHistory.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (historyEntries.length > 5) {
      const toDelete = historyEntries.slice(5).map((e) => e.id);
      await prisma.passwordHistory.deleteMany({ where: { id: { in: toDelete } } });
    }

    // 8. Actualizar contraseña
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    return {
      success: true,
      message: "¡Contraseña actualizada correctamente! Ya podés iniciar sesión.",
    };
  } catch (err: any) {
    if (err?.code === "ERR_JWT_EXPIRED") {
      return { error: "El enlace ha expirado. Solicitá uno nuevo." };
    }
    console.error("[RESET PASSWORD ERROR]", err);
    return { error: "El enlace es inválido o ya fue utilizado." };
  }
}
