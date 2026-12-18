export const imageLimit = 5 * 1024 * 1024;
const signatures = { "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image/jpeg": [0xff, 0xd8, 0xff] } as const;

/** Why a file can't be added as an image, or null. The first bytes must match the type, so a renamed file is refused. */
export function imageProblem(file: { type: string; size: number }, head: Uint8Array) {
  if (!(file.type in signatures)) return "Choose a PNG or JPEG image";
  if (file.size > imageLimit) return "Choose an image of 5 MB or less";
  if (file.size === 0 || !signatures[file.type as keyof typeof signatures].every((byte, index) => head[index] === byte)) {
    return "This file isn't a PNG or JPEG image";
  }
  return null;
}
