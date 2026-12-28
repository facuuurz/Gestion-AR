import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { huellaDeClave } from "@/lib/huella";
import { decrypt, encrypt, type SessionPayload } from "@/lib/sesion-token";

export type { SessionPayload };

const DURACION_SEG = 7 * 24 * 60 * 60; // 7 días

export async function createSession(
  user: { id: number; role: SessionPayload["role"]; username: string; name: string | null; passwordHash: string },
  recordar = false,
) {
  const session = await encrypt({
    userId: user.id,
    role: user.role,
    username: user.username,
    name: user.name,
    expiresAt: new Date(Date.now() + DURACION_SEG * 1000),
    huella: huellaDeClave(user.passwordHash),
  });

  const cookieStore = await cookies();
  cookieStore.set("session", session, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // Sin duración, la cookie se borra al cerrar el navegador. Con "Recordarme" dura lo mismo que la sesión.
    ...(recordar && { maxAge: DURACION_SEG }),
    sameSite: "lax",
    path: "/",
  });
}

/**
 * Sesión vigente, contrastada con la base: si al usuario lo borraron, le cambiaron el rol o la
 * contraseña, se nota al instante y no recién cuando vence la cookie.
 */
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  const cookieStore = await cookies();
  const session = await decrypt(cookieStore.get("session")?.value);
  if (!session?.userId) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { role: true, username: true, name: true, passwordHash: true },
  });
  if (!user || session.huella !== huellaDeClave(user.passwordHash)) return null;

  return { ...session, role: user.role, username: user.username, name: user.name };
});

export async function deleteSession() {
  const cookieStore = await cookies();
  cookieStore.delete("session");
}
