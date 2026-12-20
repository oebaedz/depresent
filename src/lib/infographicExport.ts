import * as htmlToImage from 'html-to-image';
import type { jsPDF } from 'jspdf';

export interface ExportedInfographic {
  dataUrl: string;
  base64: string;
  blob: Blob;
}

/**
 * Mengonversi gambar eksternal (http/https) di dalam elemen target ke Data URL sementara
 * agar SVG <foreignObject> tidak terkena error CORS taint saat render ke PNG.
 */
async function inlineExternalImages(root: HTMLElement): Promise<() => void> {
  const images = Array.from(root.querySelectorAll('img'));
  const restores: Array<() => void> = [];

  await Promise.all(
    images.map(async (img) => {
      const originalSrc = img.getAttribute('src') || '';
      if (!originalSrc || originalSrc.startsWith('data:') || originalSrc.startsWith('blob:')) {
        return;
      }

      try {
        const res = await fetch(originalSrc, { mode: 'cors' });
        if (!res.ok) throw new Error('Image fetch failed');
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ''));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        if (dataUrl) {
          img.setAttribute('src', dataUrl);
          await img.decode().catch(() => {});
          restores.push(() => img.setAttribute('src', originalSrc));
        }
      } catch {
        // Jika server gambar memblokir CORS, sembunyikan sementara agar export tidak gagal total
        const prevVisibility = img.style.visibility;
        img.style.visibility = 'hidden';
        restores.push(() => {
          img.style.visibility = prevVisibility;
        });
      }
    })
  );

  return () => {
    restores.forEach((fn) => fn());
  };
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Merender elemen DOM infografis menjadi gambar PNG beresolusi tinggi (2x)
 * menggunakan mesin layout asli browser (html-to-image) sehingga 100% persis tampilan layar,
 * mendukung Tailwind v4 oklch()/oklab(), CSS Grid, badge, dan shadow tanpa berantakan.
 */
export async function captureElementAsPng(element: HTMLElement): Promise<ExportedInfographic> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 800)),
      ]);
    } catch {
      // Lanjutkan jika fonts.ready gagal
    }
  }

  const restoreImages = await inlineExternalImages(element);

  try {
    const width = Math.max(element.offsetWidth, element.scrollWidth) || 720;
    const height = Math.max(element.offsetHeight, element.scrollHeight);

    const baseOptions = {
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      width,
      height,
      cacheBust: false,
      style: {
        margin: '0',
        boxShadow: 'none',
        transform: 'none',
      },
    };

    let dataUrl: string;
    try {
      dataUrl = await htmlToImage.toPng(element, baseOptions);
    } catch {
      // Fallback aman bila stylesheet font eksternal tidak mengizinkan pembacaan cssRules
      dataUrl = await htmlToImage.toPng(element, {
        ...baseOptions,
        skipFonts: true,
      });
    }

    const base64 = dataUrl.replace(/^data:image\/[^;]+;base64,/, '');
    const blob = dataUrlToBlob(dataUrl);

    return { dataUrl, base64, blob };
  } finally {
    restoreImages();
  }
}

/**
 * Merender elemen DOM menjadi gambar JPEG terkompresi namun tajam (default 1.75x, quality 0.90)
 * agar file PDF unduhan berukuran ringan (<1MB untuk 2 halaman A4) dengan tampilan tetap 100% identik.
 */
export async function captureElementAsJpeg(
  element: HTMLElement,
  options?: { pixelRatio?: number; quality?: number }
): Promise<ExportedInfographic> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 800)),
      ]);
    } catch {
      // Lanjutkan jika fonts.ready gagal
    }
  }

  const restoreImages = await inlineExternalImages(element);

  try {
    const width = Math.max(element.offsetWidth, element.scrollWidth) || 720;
    const height = Math.max(element.offsetHeight, element.scrollHeight);

    const baseOptions = {
      pixelRatio: options?.pixelRatio ?? 1.75,
      quality: options?.quality ?? 0.9,
      backgroundColor: '#ffffff',
      width,
      height,
      cacheBust: false,
      style: {
        margin: '0',
        boxShadow: 'none',
        transform: 'none',
      },
    };

    let dataUrl: string;
    try {
      dataUrl = await htmlToImage.toJpeg(element, baseOptions);
    } catch {
      dataUrl = await htmlToImage.toJpeg(element, {
        ...baseOptions,
        skipFonts: true,
      });
    }

    const base64 = dataUrl.replace(/^data:image\/[^;]+;base64,/, '');
    const blob = dataUrlToBlob(dataUrl);

    return { dataUrl, base64, blob };
  } finally {
    restoreImages();
  }
}

/**
 * Menambahkan elemen HTML ke dokumen jsPDF sebagai halaman A4 JPEG terkompresi.
 * Bila tinggi elemen melebihi 1 halaman A4 (297mm), otomatis dipotong presisi menjadi beberapa halaman tanpa gepeng.
 */
export async function appendElementToPdf(
  pdf: jsPDF,
  element: HTMLElement,
  options?: { pixelRatio?: number; quality?: number; addPageBefore?: boolean }
): Promise<void> {
  const { dataUrl } = await captureElementAsJpeg(element, {
    pixelRatio: options?.pixelRatio ?? 1.65,
    quality: options?.quality ?? 0.86,
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Gagal membaca gambar hasil render PDF.'));
    image.src = dataUrl;
  });

  const a4WidthMm = 210;
  const a4HeightMm = 297;
  const naturalHeightMm = (img.height / img.width) * a4WidthMm;

  if (naturalHeightMm <= a4HeightMm + 2) {
    if (options?.addPageBefore) {
      pdf.addPage('a4', 'portrait');
    }
    pdf.addImage(
      dataUrl,
      'JPEG',
      0,
      0,
      a4WidthMm,
      Math.min(a4HeightMm, naturalHeightMm),
      undefined,
      'FAST'
    );
    return;
  }

  // Potong vertikal presisi per tinggi 1 halaman A4
  const sliceHeightPx = Math.floor((a4HeightMm / a4WidthMm) * img.width);
  let yOffsetPx = 0;
  let sliceIndex = 0;

  while (yOffsetPx < img.height) {
    const currentSlicePx = Math.min(sliceHeightPx, img.height - yOffsetPx);
    if (currentSlicePx <= 4) break;

    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = currentSlicePx;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(
        img,
        0,
        yOffsetPx,
        img.width,
        currentSlicePx,
        0,
        0,
        img.width,
        currentSlicePx
      );
      const sliceDataUrl = canvas.toDataURL('image/jpeg', options?.quality ?? 0.86);
      if (sliceIndex > 0 || options?.addPageBefore) {
        pdf.addPage('a4', 'portrait');
      }
      const sliceHeightMm = (currentSlicePx / img.width) * a4WidthMm;
      pdf.addImage(sliceDataUrl, 'JPEG', 0, 0, a4WidthMm, sliceHeightMm, undefined, 'FAST');
    }

    yOffsetPx += currentSlicePx;
    sliceIndex++;
  }
}

