// Fotos verkleinern, damit der Speicher auf dem Handy reicht.

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Das Foto konnte nicht gelesen werden. Versuch es mit einem anderen Bild.'));
    };
    img.src = url;
  });
}

function resize(img, maxSide, quality) {
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Das Foto konnte nicht gespeichert werden.'))), 'image/jpeg', quality);
  });
}

export async function processPhoto(file) {
  const { img, url } = await loadImage(file);
  try {
    const full = await resize(img, 1600, 0.82);
    const thumb = await resize(img, 400, 0.8);
    return { full, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Gemeinsamer Haushalt (ab 2.20.0): Fotos verkleinert teilen, beim anderen daraus wieder ein Vorschaubild machen
export async function shrinkBlob(blob, maxSide = 1080, quality = 0.72) {
  const { img, url } = await loadImage(blob);
  try {
    return await resize(img, maxSide, quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function photoFromShared(blob) {
  const { img, url } = await loadImage(blob);
  try {
    return { full: blob, thumb: await resize(img, 400, 0.8) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
