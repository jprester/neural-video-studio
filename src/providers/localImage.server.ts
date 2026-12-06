import path from "node:path";
export interface LocalImageRequest {
  prompt: string;
  inputImage: string;
  outputImage: string;
  strength: number;
  seed: number;
  width: number;
  height: number;
}
// The installed Z-Image Turbo CLI supports one initialization image, not
// independent identity/composition references, masks or identity locking.
export function localImageArgs(request: LocalImageRequest) {
  if (
    !request.prompt.trim() ||
    !path.isAbsolute(request.inputImage) ||
    !path.isAbsolute(request.outputImage) ||
    request.inputImage === request.outputImage
  )
    throw new Error("Prompt and distinct absolute input/output paths required");
  if (
    !Number.isFinite(request.strength) ||
    request.strength < 0 ||
    request.strength > 1 ||
    !Number.isSafeInteger(request.seed) ||
    request.seed < 0
  )
    throw new Error("Invalid image strength or seed");
  if (
    ![request.width, request.height].every(
      (n) => Number.isInteger(n) && n >= 256 && n % 16 === 0,
    )
  )
    throw new Error("Image dimensions must be multiples of 16");
  return [
    request.prompt,
    "-W",
    String(request.width),
    "-H",
    String(request.height),
    "-s",
    String(request.seed),
    "-o",
    request.outputImage,
    "--",
    "--base-model",
    "z-image-turbo",
    "--image",
    request.inputImage,
    String(request.strength),
    "--make-conf",
  ];
}
