"use server";

import nodemailer from "nodemailer";
import { ipDelPedido, registrarIntento } from "@/lib/intentos";
import { generarTokenRecuperacion } from "@/lib/token-recuperacion";
import { prisma } from "@/lib/prisma";

function createTransporter() {
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD,
    },
  });
}

// Los datos los escribe cada usuario: sin esto podrían meter HTML propio en el correo de soporte.
const escapar = (texto: string | null) =>
  (texto || "—").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// La misma respuesta exista o no la cuenta, para que no se pueda averiguar qué correos están registrados.
const PEDIDO_RECIBIDO = {
  success: true,
  message: "Si el correo pertenece a una cuenta, soporte (gestionarsoportear@gmail.com) va a recibir tu pedido y se va a poner en contacto con vos.",
};

export async function submitRecovery(email: string) {
  if (typeof email !== "string" || !email.trim()) return { error: "Ingresá tu correo." };

  const espera = registrarIntento(`recuperar:${await ipDelPedido()}`, 5, 60);
  if (espera > 0) return { error: `Ya hiciste varios pedidos. Probá de nuevo en ${espera} minutos.` };

  const user = await prisma.user.findFirst({
    where: { email: { equals: email.trim(), mode: "insensitive" } },
  });

  if (!user) {
    return PEDIDO_RECIBIDO;
  }

  try {
    const transporter = createTransporter();

    const subject = `RECOVERY_REQUEST | email=${user.email} | dni=${user.dni ?? ""}`;

    // Generar link secreto de reseteo (válido 24h)
    const resetToken = await generarTokenRecuperacion(user);
    
    // Autodetectar URL: Primero intentamos la variable de entorno, si no existe probamos las variables automáticas de Vercel, y por último localhost.
    let baseUrl = process.env.NEXT_PUBLIC_BASE_URL;
    if (!baseUrl) {
      if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
        baseUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
      } else if (process.env.VERCEL_URL) {
        baseUrl = `https://${process.env.VERCEL_URL}`;
      } else {
        baseUrl = "https://gestionar.vercel.app"; // Forzado a producción como última opción
      }
    }
    
    // Si todavía por alguna razón tiene string de localhost y NO estamos corriendo en entorno local de desarrollo (npm run dev), lo pisamos.
    if (process.env.NODE_ENV === "production" && baseUrl.includes("localhost")) {
      baseUrl = "https://gestionar.vercel.app";
    }

    const resetUrl = `${baseUrl}/reset-password?token=${resetToken}`;

    // --------------------------------------------------
    // Texto plano: formato clave=valor para que n8n pueda
    // parsear fácilmente con un nodo Set o Function.
    // --------------------------------------------------
    const text = [
      `GESTIONAR_RECOVERY_REQUEST`,
      ``,
      `USER_EMAIL=${user.email}`,
      `RESET_URL=${resetUrl}`,
      ``,
      `--- Datos adicionales ---`,
      `nombre=${user.name ?? ""}`,
      `username=${user.username ?? ""}`,
      `dni=${user.dni ?? ""}`,
      `cuit=${user.cuit ?? ""}`,
      `telefono=${user.phone ?? ""}`,
      `local=${user.localName ?? ""}`,
      `direccion=${user.address ?? ""}`,
    ].join("\n");

    // --------------------------------------------------
    // HTML: versión visual para lectura humana
    // --------------------------------------------------
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
        <h2 style="color: #111827; margin-bottom: 4px;">🔐 Solicitud de Restablecimiento de Contraseña</h2>
        <p style="color: #6b7280; font-size: 14px; margin-top: 0;">Un usuario solicitó restablecer su contraseña en GestionAR.</p>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />

        <p style="color: #111827; font-size: 14px; font-weight: 600; margin-bottom: 4px;">📧 Datos para el reenvío al usuario (para n8n):</p>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px; background: #f9fafb; border-radius: 8px; padding: 12px; margin-bottom: 16px;">
          <tr><td style="padding: 8px 12px; color: #6b7280; width: 160px;">Email destino</td><td style="padding: 8px 12px; color: #111827; font-weight: 700;">${escapar(user.email)}</td></tr>
          <tr><td style="padding: 8px 12px; color: #6b7280;">Link de reset</td><td style="padding: 8px 12px; color: #4f46e5; word-break: break-all;"><a href="${resetUrl}">${resetUrl}</a></td></tr>
        </table>

        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
        <p style="color: #111827; font-size: 13px; font-weight: 600; margin-bottom: 8px;">Datos del usuario solicitante:</p>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr><td style="padding: 6px 0; color: #6b7280; width: 180px;">Nombre completo</td><td style="padding: 6px 0; color: #111827;">${escapar(user.name)}</td></tr>
          <tr><td style="padding: 6px 0; color: #6b7280;">Usuario</td><td style="padding: 6px 0; color: #111827;">${escapar(user.username)}</td></tr>
          <tr><td style="padding: 6px 0; color: #6b7280;">DNI</td><td style="padding: 6px 0; color: #111827;">${escapar(user.dni)}</td></tr>
          <tr><td style="padding: 6px 0; color: #6b7280;">CUIT / CUIL</td><td style="padding: 6px 0; color: #111827;">${escapar(user.cuit)}</td></tr>
          <tr><td style="padding: 6px 0; color: #6b7280;">Teléfono</td><td style="padding: 6px 0; color: #111827;">${escapar(user.phone)}</td></tr>
          <tr><td style="padding: 6px 0; color: #6b7280;">Nombre del Local</td><td style="padding: 6px 0; color: #111827;">${escapar(user.localName)}</td></tr>
          <tr><td style="padding: 6px 0; color: #6b7280;">Dirección</td><td style="padding: 6px 0; color: #111827;">${escapar(user.address)}</td></tr>
        </table>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Este correo fue generado automáticamente por GestionAR. El link expira en 24 hs.</p>
      </div>
    `;

    await transporter.sendMail({
      from: `"GestionAR" <${process.env.GMAIL_USER}>`,
      to: "gestionarsoportear@gmail.com",
      subject,
      text,   // ← texto plano con USER_EMAIL= y RESET_URL= para n8n
      html,
      headers: {
        // ← headers personalizados: n8n puede leerlos directamente
        // desde el nodo Gmail → campo "headers" del mensaje
        "X-GestionAR-Action":  "RECOVERY_REQUEST",
        "X-User-Email":         user.email,
        "X-Reset-URL":          resetUrl,
      },
    });

    return PEDIDO_RECIBIDO;
  } catch (error) {
    console.error("[RECOVERY EMAIL ERROR]", error);
    return { error: "Hubo un error al enviar el correo de soporte. Intente nuevamente." };
  }
}
