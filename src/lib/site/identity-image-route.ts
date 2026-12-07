import "server-only";

import { logServerError } from "@/lib/errors/server-error";
import { getPublicSchool } from "./school-site";
import { getSiteCoverMimeType, SITE_COVER_BUCKET } from "./site-cover";
import { isControlledIdentityImagePath, type IdentityImageKind } from "./school-identity";
import { createAdminClient } from "@/lib/supabase/admin";

// Public: the logo or cover photo of an ACTIVE school. Served from the private
// site-media bucket; anything else answers 404.
export async function serveIdentityImage(slug: string, kind: IdentityImageKind) {
  const school = await getPublicSchool(slug);
  const path = kind === "logo" ? school?.logo_path : school?.hero_path;

  if (!school || !path || !isControlledIdentityImagePath(path, school.id, kind)) {
    return notFound();
  }

  const mimeType = getSiteCoverMimeType(path);
  const bucket = createAdminClient().storage.from(SITE_COVER_BUCKET);
  const transform =
    kind === "logo"
      ? { format: "origin" as const, height: 512, quality: 85, resize: "contain" as const, width: 512 }
      : { format: "origin" as const, height: 1000, quality: 80, resize: "cover" as const, width: 1920 };
  let { data: image, error } = await bucket.download(path, { transform });

  // Image transformations are a paid Supabase feature; fall back to the original.
  if (error || !image) {
    ({ data: image, error } = await bucket.download(path));
  }

  if (error || !image || !mimeType) {
    logServerError("School identity image download failed", error, { kind, schoolId: school.id });
    return notFound();
  }

  return new Response(await image.arrayBuffer(), {
    headers: {
      // The URL carries the file name as a version, so a long cache is safe.
      "Cache-Control": "public, max-age=86400",
      "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Type": mimeType,
      "X-Content-Type-Options": "nosniff",
    },
    status: 200,
  });
}

function notFound() {
  return new Response(null, { headers: { "Cache-Control": "no-store" }, status: 404 });
}
