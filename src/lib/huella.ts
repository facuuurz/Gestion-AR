import "server-only";
import { createHash } from "crypto";

/**
 * Resumen corto del hash de la contraseña. Va dentro de la sesión y del enlace de recuperación:
 * cuando la contraseña cambia, los dos dejan de servir sin tener que guardar nada extra en la base.
 */
export const huellaDeClave = (passwordHash: string) =>
  createHash("sha256").update(passwordHash).digest("base64url").slice(0, 16);
