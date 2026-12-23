import "server-only";
import { createHash, createHmac } from "node:crypto";
import { createClient } from "@/lib/database/server";
import { confirmUpload } from "@/lib/privileged";

/**
 * Images in Neon's private buckets. The database decides who may add and read each one (storage.objects); this only
 * signs the links, and only after the database agrees.
 */
type Bucket = "feedback" | "knowledge";
export type ImageType = "image/png" | "image/jpeg";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();
const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** A link that allows one request, for a while (AWS Signature Version 4). The headers named must be sent exactly as given. */
export function signLink(method: "GET" | "HEAD" | "PUT", bucket: Bucket, name: string, seconds: number, headers: Record<string, string> = {}, now = new Date()) {
  const { AWS_ENDPOINT_URL_S3: endpoint, AWS_REGION: region, AWS_ACCESS_KEY_ID: id, AWS_SECRET_ACCESS_KEY: secret } = process.env;
  if (!endpoint || !region || !id || !secret) throw new Error("File storage isn't set up. See README.md.");
  const { origin, host } = new URL(endpoint);
  const path = `/${[bucket, ...name.split("/")].map(encode).join("/")}`;
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = `${time.slice(0, 8)}/${region}/s3/aws4_request`;
  const signed = Object.entries({ host, ...headers }).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = signed.map(([header]) => header).join(";");
  const query = Object.entries({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${id}/${scope}`,
    "X-Amz-Date": time,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": names,
  }).map(([key, value]) => `${key}=${encode(value)}`).join("&");
  const request = [method, path, query, ...signed.map(([header, value]) => `${header}:${value}`), "", names, "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", time, scope, createHash("sha256").update(request).digest("hex")].join("\n");
  const key = [region, "s3", "aws4_request"].reduce<Buffer>((last, part) => hmac(last, part), hmac(`AWS4${secret}`, time.slice(0, 8)));
  return `${origin}${path}?${query}&X-Amz-Signature=${hmac(key, toSign).toString("hex")}`;
}

/** A one-time link to upload one image of this type and size, or null when the person may not put it there. */
export async function uploadLink(bucket: Bucket, name: string, type: ImageType, size: number) {
  if (!Number.isInteger(size) || size <= 0 || size > MAX_IMAGE_BYTES) return null;
  const { error } = await (await createClient()).rpc("reserve_upload", { p_bucket: bucket, p_name: name });
  if (error) return null;
  return signLink("PUT", bucket, name, 300, { "content-length": String(size), "content-type": type });
}

/** Five-minute links to the images among these that the person may read. */
export async function readLinks(bucket: Bucket, names: string[]): Promise<Record<string, string>> {
  const { data } = await (await createClient()).rpc("readable_files", { p_bucket: bucket, p_names: names });
  return Object.fromEntries((data ?? []).map((name) => [name, signLink("GET", bucket, name, 300)]));
}

/** Tells the database what really arrived, so that it can refuse a file that is missing, too big or not an image. */
export async function checkUpload(bucket: Bucket, name: string) {
  const stored = await fetch(signLink("HEAD", bucket, name, 60), { method: "HEAD", cache: "no-store" }).catch(() => null);
  if (stored?.ok) await confirmUpload(bucket, name, Number(stored.headers.get("content-length")), stored.headers.get("content-type") ?? "");
}
