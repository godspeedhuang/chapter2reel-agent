import { readProjectFile } from "@/lib/store";

export const runtime = "nodejs";

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  srt: "text/plain; charset=utf-8",
};

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const rel = path.join("/");
  try {
    const data = await readProjectFile(rel);
    const type = TYPES[rel.split(".").pop() ?? ""] ?? "application/octet-stream";
    return new Response(new Uint8Array(data), { headers: { "content-type": type, "cache-control": "no-store" } });
  } catch {
    return new Response("not found", { status: 404 });
  }
}
