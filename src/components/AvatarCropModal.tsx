import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  LoaderCircle,
  Move,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface AvatarCropModalProps {
  file: File | null;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const STAGE_SIZE = 260;
const EXPORT_SIZE = 256;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

interface LoadedImageInfo {
  objectUrl: string;
  img: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  baseScale: number;
}

export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  file,
  onCancel,
  onConfirm,
}) => {
  const [imageInfo, setImageInfo] = useState<LoadedImageInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [exporting, setExporting] = useState(false);

  const dragStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (!file) {
      setImageInfo(null);
      setError(null);
      setLoading(false);
      return;
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setImageInfo(null);
      setError('يرجى اختيار صورة بصيغة JPG أو PNG أو WebP فقط.');
      setLoading(false);
      return;
    }

    if (file.size > MAX_INPUT_BYTES) {
      setImageInfo(null);
      setError('حجم الصورة كبير جداً. الحد الأقصى 10 ميجابايت.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    const objectUrl = URL.createObjectURL(file);
    setLoading(true);
    setError(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });

    const el = new Image();
    el.onload = () => {
      if (cancelled) {
        URL.revokeObjectURL(objectUrl);
        return;
      }
      const naturalWidth = el.naturalWidth || el.width;
      const naturalHeight = el.naturalHeight || el.height;
      if (!naturalWidth || !naturalHeight) {
        URL.revokeObjectURL(objectUrl);
        setError('أبعاد الصورة غير صالحة.');
        setLoading(false);
        return;
      }
      const baseScale = Math.max(
        STAGE_SIZE / naturalWidth,
        STAGE_SIZE / naturalHeight
      );
      setImageInfo({
        objectUrl,
        img: el,
        naturalWidth,
        naturalHeight,
        baseScale,
      });
      setLoading(false);
    };
    el.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      if (cancelled) return;
      setError('تعذر قراءة ملف الصورة المختار.');
      setLoading(false);
    };
    el.src = objectUrl;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  const clampOffset = useCallback(
    (rawX: number, rawY: number, targetZoom: number) => {
      if (!imageInfo) return { x: 0, y: 0 };
      const displayScale = imageInfo.baseScale * targetZoom;
      const renderedW = imageInfo.naturalWidth * displayScale;
      const renderedH = imageInfo.naturalHeight * displayScale;
      const maxX = Math.max(0, (renderedW - STAGE_SIZE) / 2);
      const maxY = Math.max(0, (renderedH - STAGE_SIZE) / 2);
      return {
        x: Math.min(maxX, Math.max(-maxX, rawX)),
        y: Math.min(maxY, Math.max(-maxY, rawY)),
      };
    },
    [imageInfo]
  );

  const handleZoomChange = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoomRaw));
      setZoom(nextZoom);
      setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom));
    },
    [clampOffset]
  );

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!imageInfo || exporting) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    setOffset(clampOffset(drag.originX + dx, drag.originY + dy, zoom));
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStartRef.current = null;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    if (!imageInfo) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    handleZoomChange(Number((zoom + delta).toFixed(2)));
  }

  function handleReset() {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }

  function handleConfirmCrop() {
    if (!imageInfo || exporting) return;
    setExporting(true);
    try {
      const displayScale = imageInfo.baseScale * zoom;
      const renderedW = imageInfo.naturalWidth * displayScale;
      const renderedH = imageInfo.naturalHeight * displayScale;
      const imgLeft = (STAGE_SIZE - renderedW) / 2 + offset.x;
      const imgTop = (STAGE_SIZE - renderedH) / 2 + offset.y;

      const sx = Math.max(0, -imgLeft / displayScale);
      const sy = Math.max(0, -imgTop / displayScale);
      const sw = Math.min(imageInfo.naturalWidth - sx, STAGE_SIZE / displayScale);
      const sh = Math.min(imageInfo.naturalHeight - sy, STAGE_SIZE / displayScale);

      const canvas = document.createElement('canvas');
      canvas.width = EXPORT_SIZE;
      canvas.height = EXPORT_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setError('المتصفح لا يدعم معالجة الصور.');
        setExporting(false);
        return;
      }

      ctx.fillStyle = '#0f1814';
      ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      ctx.drawImage(
        imageInfo.img,
        sx,
        sy,
        sw,
        sh,
        0,
        0,
        EXPORT_SIZE,
        EXPORT_SIZE
      );

      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.86);
      if (!jpegDataUrl.startsWith('data:image/jpeg;base64,')) {
        setError('تعذر حفظ الصورة المقصوصة.');
        setExporting(false);
        return;
      }
      onConfirm(jpegDataUrl);
    } catch {
      setError('حدث خطأ أثناء قص الصورة.');
    } finally {
      setExporting(false);
    }
  }

  if (!file) return null;

  const displayScale = imageInfo ? imageInfo.baseScale * zoom : 1;
  const renderedW = imageInfo ? imageInfo.naturalWidth * displayScale : STAGE_SIZE;
  const renderedH = imageInfo ? imageInfo.naturalHeight * displayScale : STAGE_SIZE;
  const imgLeft = (STAGE_SIZE - renderedW) / 2 + offset.x;
  const imgTop = (STAGE_SIZE - renderedH) / 2 + offset.y;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="تعديل وقص الصورة الشخصية"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-[400px] rounded-[24px] border border-[#283930] bg-gradient-to-b from-[#121b17] to-[#0a0f0d] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.8)] space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-bold text-[#f1f2ec]">
              ضبط وقص الصورة الشخصية
            </h2>
            <p className="text-[11px] text-[#8ea095] mt-0.5 flex items-center gap-1">
              <Move size={12} className="text-[#55c69a]" />
              <span>اسحب الصورة لتحريكها واستخدم التكبير لضبط الإطار</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق"
            className="min-w-[36px] min-h-[36px] rounded-[10px] border border-[#223029] bg-[#101613] text-[#9eb0a5] hover:text-[#f1f2ec] grid place-items-center"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex justify-center">
          {loading ? (
            <div className="w-[260px] h-[260px] rounded-[20px] border border-[#223029] bg-[#080d0b] flex flex-col items-center justify-center gap-2 text-[#9eb0a5]">
              <LoaderCircle size={24} className="animate-spin text-[#55c69a]" />
              <span className="text-[11px]">جاري تجهيز الصورة...</span>
            </div>
          ) : error ? (
            <div className="w-[260px] h-[220px] rounded-[20px] border border-[#5f2b2f] bg-[#241315] p-4 flex flex-col items-center justify-center gap-3 text-center">
              <p className="text-[12px] text-[#f0a5a5] leading-[1.7]">{error}</p>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[38px] px-4 rounded-[10px] border border-[#5f2b2f] bg-[#30191c] text-[#f7c5c5] text-[11px] font-semibold"
              >
                حسناً
              </button>
            </div>
          ) : imageInfo ? (
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
              className={`relative w-[260px] h-[260px] rounded-[20px] overflow-hidden bg-[#070a09] border border-[#26362e] select-none touch-none ${
                isDragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              <img
                src={imageInfo.objectUrl}
                alt="معاينة القص"
                draggable={false}
                className="absolute max-w-none max-h-none pointer-events-none select-none"
                style={{
                  width: `${renderedW}px`,
                  height: `${renderedH}px`,
                  left: `${imgLeft}px`,
                  top: `${imgTop}px`,
                }}
              />
              {/* Circular Avatar Cutout Guide */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#55c69a]/90"
                style={{
                  boxShadow: '0 0 0 9999px rgba(8, 10, 12, 0.72)',
                }}
              />
            </div>
          ) : null}
        </div>

        {imageInfo && !error && (
          <div className="space-y-3">
            <div className="flex items-center gap-2.5 bg-[#0a0f0d] border border-[#1f2b24] rounded-[14px] px-3 py-2">
              <button
                type="button"
                onClick={() => handleZoomChange(Number((zoom - 0.15).toFixed(2)))}
                disabled={zoom <= MIN_ZOOM}
                aria-label="تصغير"
                className="min-w-[34px] min-h-[34px] rounded-[9px] bg-[#131c18] border border-[#24332b] text-[#c9d1cb] grid place-items-center disabled:opacity-40"
              >
                <ZoomOut size={15} />
              </button>

              <input
                type="range"
                aria-label="تكبير وتصغير الصورة"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.05}
                value={zoom}
                onChange={(e) => handleZoomChange(Number(e.target.value))}
                className="flex-1 accent-[#55c69a] cursor-pointer"
              />

              <button
                type="button"
                onClick={() => handleZoomChange(Number((zoom + 0.15).toFixed(2)))}
                disabled={zoom >= MAX_ZOOM}
                aria-label="تكبير"
                className="min-w-[34px] min-h-[34px] rounded-[9px] bg-[#131c18] border border-[#24332b] text-[#c9d1cb] grid place-items-center disabled:opacity-40"
              >
                <ZoomIn size={15} />
              </button>

              <button
                type="button"
                onClick={handleReset}
                aria-label="إعادة ضبط الموضع"
                title="إعادة ضبط"
                className="min-w-[34px] min-h-[34px] rounded-[9px] bg-[#131c18] border border-[#24332b] text-[#c9ad72] grid place-items-center"
              >
                <RotateCcw size={14} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={exporting}
                onClick={handleConfirmCrop}
                className="min-h-[46px] rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-1.5 shadow-[0_8px_22px_rgba(29,118,88,0.28)] disabled:opacity-60"
              >
                {exporting ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Check size={16} />
                )}
                <span>اعتماد الصورة</span>
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={onCancel}
                className="min-h-[46px] rounded-[13px] border border-[#24322b] bg-[#121a16] text-[#c3cec6] text-[13px] font-semibold"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
