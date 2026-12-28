const LADO_MAXIMO = 256;

/**
 * Achica la foto de perfil antes de subirla. Viaja en todas las páginas (está en el encabezado),
 * así que una foto de celular de 4 MB hacía lenta toda la app.
 */
export async function prepararFoto(archivo: File): Promise<string> {
  if (!archivo.type.startsWith("image/")) throw new Error("Elegí un archivo de imagen.");

  const url = URL.createObjectURL(archivo);
  try {
    const imagen = new Image();
    imagen.src = url;
    await imagen.decode().catch(() => {
      throw new Error("No se pudo leer la imagen. Probá con una foto JPG o PNG.");
    });

    // Se recorta al cuadrado del centro, que es lo que muestra el círculo.
    const lado = Math.min(imagen.naturalWidth, imagen.naturalHeight);
    const final = Math.min(lado, LADO_MAXIMO);
    const lienzo = document.createElement("canvas");
    lienzo.width = lienzo.height = final;
    const ctx = lienzo.getContext("2d");
    if (!ctx || !lado) throw new Error("No se pudo procesar la imagen.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(imagen, (imagen.naturalWidth - lado) / 2, (imagen.naturalHeight - lado) / 2, lado, lado, 0, 0, final, final);
    return lienzo.toDataURL("image/webp", 0.85); // si el navegador no hace WebP, devuelve PNG
  } finally {
    URL.revokeObjectURL(url);
  }
}
