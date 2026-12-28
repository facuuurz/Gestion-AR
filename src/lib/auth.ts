"use server";

import { compare } from "bcryptjs";
import { redirect } from "next/navigation";
import { ipDelPedido, olvidarIntentos, registrarIntento } from "@/lib/intentos";
import { prisma } from "@/lib/prisma";
import { createSession, deleteSession } from "./session";

// Se compara contra este hash cuando el usuario no existe, para que la respuesta tarde lo mismo
// y no se pueda adivinar qué usuarios hay midiendo el tiempo.
const HASH_FALSO = "$2b$10$ytI3Hql28r3UAucWthNFEe/tdHTmq07dj5n/Ml3De6CtamnndtPeS";

export async function login(_prevState: unknown, formData: FormData): Promise<{ error?: string; username?: string }> {
  const identifier = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!identifier || !password) {
    return { error: "Por favor, ingresa usuario y contraseña." };
  }

  const claveIntentos = `login:${await ipDelPedido()}:${identifier.toLowerCase()}`;
  const espera = registrarIntento(claveIntentos, 8, 15);
  if (espera > 0) {
    return { username: identifier, error: `Demasiados intentos. Probá de nuevo en ${espera} minutos.` };
  }

  // Buscar por username o email
  const user = await prisma.user.findFirst({
    where: { OR: [{ username: identifier }, { email: identifier }] },
  });

  const isMatch = await compare(password, user?.passwordHash ?? HASH_FALSO);
  if (!user || !isMatch) {
    return { username: identifier, error: "Credenciales inválidas." };
  }

  olvidarIntentos(claveIntentos);
  await prisma.user.update({ where: { id: user.id }, data: { lastActive: new Date() } });
  await createSession(user, formData.get("remember-me") === "on");

  redirect("/");
}

export async function logout() {
  await deleteSession();
  redirect("/login");
}
