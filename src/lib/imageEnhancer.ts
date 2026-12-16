export type ScanEnhanceMode = 'magic' | 'bw' | 'original';

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * CamScanner-style automatic document enhancement:
 * - Optional 90-degree rotations
 * - Scales cleanly to high-resolution scan width (max 1650px)
 * - Estimates local paper illumination / white point on a coarse grid
 *   to flatten uneven shadows and warm paper tint into crisp white paper
 * - Enhances ink/cross contrast & applies subtle sharpening
 */
export async function enhanceScannedDocument(
  sourceDataUrl: string,
  mode: ScanEnhanceMode,
  rotationDeg = 0
): Promise<string> {
  const img = await loadImageElement(sourceDataUrl);

  const normRot = ((rotationDeg % 360) + 360) % 360;
  const swapDims = normRot === 90 || normRot === 270;

  const rawW = img.naturalWidth || img.width;
  const rawH = img.naturalHeight || img.height;

  const targetMax = 1650;
  const maxDim = Math.max(rawW, rawH);
  const scale = maxDim > targetMax ? targetMax / maxDim : 1;

  const scaledW = Math.max(1, Math.round(rawW * scale));
  const scaledH = Math.max(1, Math.round(rawH * scale));

  const outW = swapDims ? scaledH : scaledW;
  const outH = swapDims ? scaledW : scaledH;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return sourceDataUrl;

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((normRot * Math.PI) / 180);
  ctx.drawImage(img, -scaledW / 2, -scaledH / 2, scaledW, scaledH);
  ctx.restore();

  if (mode === 'original') {
    return canvas.toDataURL('image/jpeg', 0.92);
  }

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;

  // Estimate local background illumination on a coarse grid (e.g. 16x16 blocks)
  const blockSize = Math.max(24, Math.floor(Math.min(outW, outH) / 14));
  const gridCols = Math.ceil(outW / blockSize);
  const gridRows = Math.ceil(outH / blockSize);
  const bgR = new Float32Array(gridCols * gridRows);
  const bgG = new Float32Array(gridCols * gridRows);
  const bgB = new Float32Array(gridCols * gridRows);

  for (let gy = 0; gy < gridRows; gy++) {
    for (let gx = 0; gx < gridCols; gx++) {
      const xStart = gx * blockSize;
      const yStart = gy * blockSize;
      const xEnd = Math.min(outW, xStart + blockSize);
      const yEnd = Math.min(outH, yStart + blockSize);

      // Sample bright percentile (~85th percentile luminance) as paper background estimate
      let maxLum = 0;
      let sumTopR = 0;
      let sumTopG = 0;
      let sumTopB = 0;
      let topCount = 0;

      const step = 3;
      for (let y = yStart; y < yEnd; y += step) {
        for (let x = xStart; x < xEnd; x += step) {
          const idx = (y * outW + x) * 4;
          const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          if (lum > maxLum) maxLum = lum;
        }
      }

      const threshold = maxLum * 0.85;
      for (let y = yStart; y < yEnd; y += step) {
        for (let x = xStart; x < xEnd; x += step) {
          const idx = (y * outW + x) * 4;
          const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          if (lum >= threshold) {
            sumTopR += data[idx];
            sumTopG += data[idx + 1];
            sumTopB += data[idx + 2];
            topCount++;
          }
        }
      }

      const gIdx = gy * gridCols + gx;
      if (topCount > 0) {
        bgR[gIdx] = Math.max(110, sumTopR / topCount);
        bgG[gIdx] = Math.max(110, sumTopG / topCount);
        bgB[gIdx] = Math.max(110, sumTopB / topCount);
      } else {
        bgR[gIdx] = 240;
        bgG[gIdx] = 240;
        bgB[gIdx] = 240;
      }
    }
  }

  // Normalize pixels against local paper background & boost contrast
  for (let y = 0; y < outH; y++) {
    const gyf = Math.min(gridRows - 1, y / blockSize);
    const gy0 = Math.floor(gyf);
    const gy1 = Math.min(gridRows - 1, gy0 + 1);
    const ty = gyf - gy0;

    for (let x = 0; x < outW; x++) {
      const gxf = Math.min(gridCols - 1, x / blockSize);
      const gx0 = Math.floor(gxf);
      const gx1 = Math.min(gridCols - 1, gx0 + 1);
      const tx = gxf - gx0;

      const i00 = gy0 * gridCols + gx0;
      const i10 = gy0 * gridCols + gx1;
      const i01 = gy1 * gridCols + gx0;
      const i11 = gy1 * gridCols + gx1;

      const localR =
        (bgR[i00] * (1 - tx) + bgR[i10] * tx) * (1 - ty) +
        (bgR[i01] * (1 - tx) + bgR[i11] * tx) * ty;
      const localG =
        (bgG[i00] * (1 - tx) + bgG[i10] * tx) * (1 - ty) +
        (bgG[i01] * (1 - tx) + bgG[i11] * tx) * ty;
      const localB =
        (bgB[i00] * (1 - tx) + bgB[i10] * tx) * (1 - ty) +
        (bgB[i01] * (1 - tx) + bgB[i11] * tx) * ty;

      const idx = (y * outW + x) * 4;
      let r = (data[idx] / localR) * 255;
      let g = (data[idx + 1] / localG) * 255;
      let b = (data[idx + 2] / localB) * 255;

      if (mode === 'bw') {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        // High-contrast document S-curve
        const norm = Math.max(0, Math.min(255, gray));
        const val =
          norm > 212
            ? 255
            : norm < 95
              ? Math.max(0, norm * 0.45)
              : Math.min(255, Math.max(0, (norm - 95) * (255 / 117)));
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
      } else {
        // Magic Color: whiten near-white paper while keeping ink saturation crisp
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 224) {
          r = Math.min(255, r * 1.08 + 18);
          g = Math.min(255, g * 1.08 + 18);
          b = Math.min(255, b * 1.08 + 18);
        } else {
          // Gentle contrast & ink deepening
          r = Math.max(0, Math.min(255, (r - 128) * 1.18 + 122));
          g = Math.max(0, Math.min(255, (g - 128) * 1.18 + 122));
          b = Math.max(0, Math.min(255, (b - 128) * 1.18 + 122));
        }
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.92);
}

export function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
