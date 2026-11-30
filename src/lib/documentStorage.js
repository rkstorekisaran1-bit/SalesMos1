import { supabase } from "./supabase";

export async function configureDocumentBucket() {
  if (!supabase) {
    throw new Error("Supabase belum terhubung.");
  }

  const { data, error } = await supabase.storage.updateBucket(
    "chery-documents",
    {
      public: false,
      fileSizeLimit: 10 * 1024 * 1024,
      allowedMimeTypes: [
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/pdf",
      ],
    }
  );

  if (error) {
    throw error;
  }

  return data;
}