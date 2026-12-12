// Konversi & kompresi gambar ke WebP langsung di browser sebelum upload ke Supabase Storage
export async function compressImageToWebp(file, { maxWidth = 1280, quality = 0.8 } = {}) {
  if (!file) throw new Error("File gambar tidak ditemukan.");

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Format gambar tidak didukung browser."));
    image.src = dataUrl;
  });

  const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
  const width = Math.max(1, Math.round(img.width * ratio));
  const height = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, width, height);

  const webpDataUrl = canvas.toDataURL("image/webp", quality);
  const base64 = webpDataUrl.split(",")[1] || "";
  const approxBytes = Math.round((base64.length * 3) / 4);

  return {
    dataUrl: webpDataUrl,
    base64,
    width,
    height,
    sizeKB: Math.max(1, Math.round(approxBytes / 1024)),
    mimeType: "image/webp",
  };
}
