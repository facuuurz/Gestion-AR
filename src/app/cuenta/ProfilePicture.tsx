"use client";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "react-hot-toast";
import { prepararFoto } from "@/lib/imagen";
import { updateProfilePicture } from "@/actions/usuarios";
import { Camera, Trash2, Upload } from "lucide-react";

interface ProfilePictureProps {
  initials: string;
  currentPicture?: string | null;
}

export default function ProfilePicture({ initials, currentPicture }: ProfilePictureProps) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [picture, setPicture] = useState(currentPicture);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMounted(true); }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = ""; // para poder elegir la misma foto de nuevo

    setIsModalOpen(false);
    setIsLoading(true);
    try {
      const foto = await prepararFoto(file);
      const result = await updateProfilePicture(foto);
      if (!result.success) throw new Error(result.error);
      setPicture(foto);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar la foto.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRemovePicture = async () => {
    setIsLoading(true);
    setIsModalOpen(false);
    const result = await updateProfilePicture("");
    if (result.success) {
      setPicture(null);
      router.refresh();
    } else {
      toast.error(result.error);
    }
    setIsLoading(false);
  };

  // Modal content
  const modal = isModalOpen && mounted ? createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-neutral-200 overflow-hidden">

        {/* Header */}
        <div className="p-6 pb-0 flex flex-col items-center text-center">
          <div className="h-12 w-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mb-4">
            <Camera className="w-6 h-6" />
          </div>
          <h3 className="text-xl font-bold text-gray-900">Foto de Perfil</h3>
          <p className="mt-1 text-sm text-gray-500">¿Qué deseas hacer con tu foto?</p>
        </div>

        {/* Opciones */}
        <div className="p-6 flex flex-col gap-3 mt-2">
          {/* Cargar nueva imagen */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-black text-white hover:bg-gray-800 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 shadow-md hover:shadow-lg text-left group"
          >
            <div className="p-2 rounded-lg bg-white/10">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-semibold">Cargar nueva imagen</p>
              <p className="text-xs text-white/60">JPG o PNG</p>
            </div>
          </button>

          {/* Eliminar foto — solo si tiene foto */}
          {picture && (
            <button
              onClick={handleRemovePicture}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-gray-200 hover:border-red-400 hover:bg-red-50 transition-all text-left group"
            >
              <div className="p-2 rounded-lg bg-red-50 group-hover:bg-red-500 group-hover:text-white text-red-500 transition-colors">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-900">Eliminar foto de perfil</p>
                <p className="text-xs text-gray-400">Volverás a ver tus iniciales</p>
              </div>
            </button>
          )}

          {/* Cancelar */}
          <button
            onClick={() => setIsModalOpen(false)}
            className="w-full px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-black hover:text-white hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 text-sm"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>,
    document.body
  ) : null;

  return (
    <div className="flex flex-col items-center">
      {/* Avatar clickeable */}
      <button
        type="button"
        aria-label="Cambiar foto de perfil"
        onClick={() => setIsModalOpen(true)}
        className="relative w-24 h-24 rounded-full bg-gradient-to-tr from-blue-500 to-indigo-500 text-white flex items-center justify-center text-4xl font-bold shadow-lg mb-4 cursor-pointer overflow-hidden group border-4 border-white"
        title="Cambiar foto de perfil"
      >
        {picture ? (
          <img src={picture} alt="Foto de perfil" className="w-full h-full object-cover" />
        ) : (
          <span>{initials}</span>
        )}

        {/* Overlay hover */}
        <div className="absolute inset-0 bg-black/50 hidden group-hover:flex items-center justify-center transition-all">
          <Camera className="w-6 h-6 text-white" />
        </div>

        {/* Spinner mientras carga */}
        {isLoading && (
          <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
            <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
          </div>
        )}
      </button>

      <input
        type="file"
        accept="image/*"
        className="hidden"
        ref={fileInputRef}
        onChange={handleFileChange}
      />

      {modal}
    </div>
  );
}
