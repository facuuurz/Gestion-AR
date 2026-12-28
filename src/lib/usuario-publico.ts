import type { Prisma } from "@prisma/client";

/**
 * Datos de un usuario que pueden llegar al navegador. Usar siempre este select en las páginas:
 * sin él viaja también el hash de la contraseña.
 */
export const DATOS_PUBLICOS = {
  id: true,
  email: true,
  name: true,
  username: true,
  profilePicture: true,
  role: true,
  phone: true,
  address: true,
  localName: true,
  dni: true,
  cuit: true,
  lastActive: true,
  seniorityDate: true,
  createdById: true,
  createdAt: true,
} satisfies Prisma.UserSelect;
