import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { huellaDeClave } from "@/lib/huella";
import { prisma } from "@/lib/prisma";

// Este archivo NO lleva "use server" a propósito: es de uso interno del servidor.

function getSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET no está definido en las variables de entorno");
  return new TextEncoder().encode(secret);
}

/** Enlace de recuperación: vence en 24 horas y sirve una sola vez, porque lleva la huella de la clave actual. */
export async function generarTokenRecuperacion(user: { email: string; passwordHash: string }) {
  return new SignJWT({ email: user.email, huella: huellaDeClave(user.passwordHash) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getSecret());
}

/** Devuelve el usuario del enlace, o null si el enlace ya se usó. Lanza un error si venció o es falso. */
export async function usuarioDelToken(token: string) {
  const { payload } = await jwtVerify(token, getSecret(), { algorithms: ["HS256"] });
  const user = await prisma.user.findUnique({
    where: { email: String(payload.email ?? "") },
    include: { passwordHistory: { orderBy: { createdAt: "desc" }, take: 5 } },
  });
  return user && payload.huella === huellaDeClave(user.passwordHash) ? user : null;
}
