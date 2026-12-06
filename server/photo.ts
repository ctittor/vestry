import multer from "multer";
import sharp from "sharp";
import { fileType } from "./security.js";
import { scan } from "./storage.js";

function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
export const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: (process.env.VERCEL ? 4 : 5) * 1024 * 1024,
    files: 1,
    fields: 0,
  },
});
/** Validates a still JPEG/PNG/WebP, strips metadata and returns a 512px WebP thumbnail. */
export async function processPhoto(buffer?: Buffer): Promise<Buffer> {
  if (!buffer) fail(400, "Choose a JPEG, PNG or WebP photo.");
  const mime =
    buffer.subarray(0, 4).toString() === "RIFF" &&
    buffer.subarray(8, 12).toString() === "WEBP"
      ? "image/webp"
      : fileType(buffer);
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime || ""))
    fail(400, "Choose a JPEG, PNG or WebP photo.");
  let image: Buffer;
  try {
    const input = sharp(buffer, { limitInputPixels: 16000000, animated: false });
    const metadata = await input.metadata();
    if (
      !["jpeg", "png", "webp"].includes(metadata.format || "") ||
      (metadata.pages || 1) > 1
    )
      throw new Error("animated");
    image = await input
      .rotate()
      .resize(512, 512, { fit: "cover", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    fail(400, "This photo cannot be read. Use a still image up to 16 megapixels.");
  }
  await scan(buffer);
  return image;
}
