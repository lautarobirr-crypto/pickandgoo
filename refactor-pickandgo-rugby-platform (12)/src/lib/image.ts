export interface ImageUploadResult {
  dataUrl: string;
  bytes: number;
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("El archivo no es una imagen válida."));
    image.src = src;
  });
}

/** Devuelve un WebP cuadrado-contained, sin recortes ni deformaciones, con fondo transparente. */
export async function compressImage(file: File, maxSide = 512, maxBytes = 350_000): Promise<ImageUploadResult> {
  if (!file.type.startsWith("image/")) throw new Error("Seleccioná un archivo de imagen.");
  if (file.size > 12_000_000) throw new Error("La imagen original supera los 12 MB.");
  const source = await readFile(file);
  const image = await loadImage(source);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error("No se pudieron leer las dimensiones de la imagen.");
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("El navegador no permite procesar imágenes.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  // object-fit: contain — el logo se conserva completo y con su relación de aspecto.
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  let quality = 0.86;
  let dataUrl = canvas.toDataURL("image/webp", quality);
  while (dataUrl.length * 0.75 > maxBytes && quality > 0.45) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL("image/webp", quality);
  }
  if (dataUrl.length * 0.75 > maxBytes) {
    const smaller = document.createElement("canvas");
    smaller.width = Math.max(1, Math.round(canvas.width * 0.72));
    smaller.height = Math.max(1, Math.round(canvas.height * 0.72));
    const smallContext = smaller.getContext("2d");
    if (!smallContext) throw new Error("No se pudo comprimir la imagen.");
    smallContext.drawImage(canvas, 0, 0, smaller.width, smaller.height);
    dataUrl = smaller.toDataURL("image/webp", 0.72);
  }
  if (dataUrl.length * 0.75 > maxBytes) throw new Error("La imagen sigue siendo demasiado grande. Usá un archivo más liviano.");
  return { dataUrl, bytes: Math.round(dataUrl.length * 0.75) };
}
