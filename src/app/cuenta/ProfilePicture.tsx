"use client";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { updateProfilePicture } from "@/actions/usuarios";
import { Camera, Trash2, Upload } from "lucide-react";

interface ProfilePictureProps {
  userId: number;
  initials: string;
  currentPicture?: string | null;
}

export default function ProfilePicture({ userId, initials, currentPicture }: ProfilePictureProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [picture, setPicture] = useState(currentPicture);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMounted(true); }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      alert("La imagen no debe superar los 5MB.");
      return;
    }
    if (!file.type.startsWith("image/")) {
      alert("Por favor selecciona una imagen válida.");
      return;
    }

    setIsModalOpen(false);
    setIsLoading(true);

    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64String = reader.result as string;
      const result = await updateProfilePicture(userId, base64String);
      if (result.success) {
        setPicture(base64String);
      } else {
        alert(result.error);
      }
      setIsLoading(false);
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePicture = async () => {
    setIsLoading(true);
    setIsModalOpen(false);
    const result = await updateProfilePicture(userId, "");
    if (result.success) {
      setPicture(null);
    } else {
      alert(result.error);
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
              <p className="text-xs text-white/60">JPG, PNG o GIF · Máximo 5MB</p>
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
      <div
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
      </div>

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
