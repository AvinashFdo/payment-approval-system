import sharp from "sharp";

const PADDING_RATIO = 0.08; // margin re-added after trim, as a fraction of the trimmed dimension
const MAX_DIMENSION = 800; // signatures are simple line art - plenty crisp at any display size

// Crops uniform whitespace/transparent margins from around a signature mark (leaving a
// small padding so the mark isn't cut edge-to-edge), then caps the resolution so a huge
// source photo/export doesn't get embedded at full pixel size in the PDF (jsPDF embeds
// PNGs near-uncompressed, so a 6250x6250 source produces a 100+ MB PDF). Background colour
// for trim is auto-detected from the top-left pixel, so this works for white canvases and
// transparent PNGs alike. Returns null if nothing was improved or processing fails, so the
// caller can fall back to storing the original image unmodified.
export async function cropSignatureWhitespace(buffer: Buffer): Promise<Buffer | null> {
  try {
    const original = await sharp(buffer).metadata();
    if (!original.width || !original.height) return null;

    let working = buffer;
    let workingWidth = original.width;
    let workingHeight = original.height;
    let changed = false;

    const trimmedBuffer = await sharp(buffer).trim({ threshold: 10 }).toBuffer();
    const trimmed = await sharp(trimmedBuffer).metadata();
    const trimChanged =
      !!trimmed.width && !!trimmed.height &&
      (trimmed.width !== original.width || trimmed.height !== original.height);

    if (trimChanged) {
      const padX = Math.round(trimmed.width! * PADDING_RATIO);
      const padY = Math.round(trimmed.height! * PADDING_RATIO);
      working = await sharp(trimmedBuffer)
        .extend({
          top: padY,
          bottom: padY,
          left: padX,
          right: padX,
          background: trimmed.hasAlpha ? { r: 255, g: 255, b: 255, alpha: 0 } : { r: 255, g: 255, b: 255, alpha: 1 },
        })
        .png()
        .toBuffer();
      const paddedMeta = await sharp(working).metadata();
      workingWidth = paddedMeta.width ?? workingWidth;
      workingHeight = paddedMeta.height ?? workingHeight;
      changed = true;
    }

    // Cap resolution regardless of whether trimming found anything to crop - a source
    // image can already be tightly composed yet still be enormous in pixel dimensions.
    if (workingWidth > MAX_DIMENSION || workingHeight > MAX_DIMENSION) {
      working = await sharp(working)
        .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
        .png()
        .toBuffer();
      changed = true;
    }

    return changed ? working : null;
  } catch {
    return null;
  }
}
