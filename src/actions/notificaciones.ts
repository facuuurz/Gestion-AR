"use server";

import { prisma } from "@/lib/prisma";
import { exigirSesion } from "@/lib/permisos";

// Cada usuario ve y toca solo SUS notificaciones: el usuario sale de la sesión, nunca del navegador.

export async function getRecentNotificationsAction() {
  try {
    const { userId } = await exigirSesion();
    return await prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
  } catch (error) {
    console.error("Error fetching recent notifications:", error);
    return [];
  }
}

export async function markNotificationsAsReadAction(notificationIds: number[]) {
  try {
    const { userId } = await exigirSesion();
    await prisma.notification.updateMany({
      where: { userId, id: { in: notificationIds } },
      data: { isRead: true },
    });
  } catch (error) {
    console.error("Error marking notifications as read:", error);
  }
}

export async function deleteNotificationsAction(notificationIds: number[]) {
  try {
    const { userId } = await exigirSesion();
    await prisma.notification.deleteMany({
      where: { userId, id: { in: notificationIds } },
    });
  } catch (error) {
    console.error("Error deleting notifications:", error);
  }
}
