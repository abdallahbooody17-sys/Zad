const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const TARGET_SIZE = 256;

export async function resizeAvatarToDataUrl(file: File): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('يرجى اختيار صورة بصيغة JPG أو PNG أو WebP فقط.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('حجم الصورة كبير جداً. الحد الأقصى 10 ميجابايت.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('أبعاد الصورة غير صالحة.');
    }

    const cropSide = Math.min(width, height);
    const sx = Math.floor((width - cropSide) / 2);
    const sy = Math.floor((height - cropSide) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_SIZE;
    canvas.height = TARGET_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('المتصفح لا يدعم معالجة الصور.');
    }

    ctx.fillStyle = '#0f1814';
    ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);
    ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, TARGET_SIZE, TARGET_SIZE);

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.84);
    if (!jpegDataUrl.startsWith('data:image/jpeg;base64,')) {
      throw new Error('تعذر ضغط الصورة المختارة.');
    }
    return jpegDataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
