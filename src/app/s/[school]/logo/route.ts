import { serveIdentityImage } from "@/lib/site/identity-image-route";

export async function GET(_request: Request, context: { params: Promise<{ school: string }> }) {
  return serveIdentityImage((await context.params).school, "logo");
}
