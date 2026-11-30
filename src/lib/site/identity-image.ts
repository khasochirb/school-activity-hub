import {
  CLUB_MEDIA_MIME_EXTENSIONS,
  detectStaticImage,
  isClubMediaMimeType,
  type ClubMediaMimeType,
  type ClubMediaValidationCode,
} from "@/lib/clubs/club-media";
import { IDENTITY_IMAGE_RULES, type IdentityImageKind } from "./school-identity";

export type IdentityImageInspection =
  | { height: number; mimeType: ClubMediaMimeType; ok: true; width: number }
  | { code: ClubMediaValidationCode; ok: false };

// The same check runs in the browser before upload and on the server after.
export function inspectIdentityImage(
  input: ArrayBuffer | Uint8Array,
  claimedMimeType: string,
  kind: IdentityImageKind,
): IdentityImageInspection {
  const rules = IDENTITY_IMAGE_RULES[kind];

  if (!isClubMediaMimeType(claimedMimeType)) return { code: "invalidType", ok: false };

  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  if (bytes.byteLength > rules.maxBytes) return { code: "tooLarge", ok: false };

  const detected = detectStaticImage(bytes);

  if (!detected) return { code: "invalidImage", ok: false };
  if (detected.mimeType !== claimedMimeType) return { code: "mimeMismatch", ok: false };
  if (detected.animated) return { code: "animated", ok: false };
  if (detected.width < rules.minWidth || detected.height < rules.minHeight) return { code: "dimensions", ok: false };

  return { height: detected.height, mimeType: detected.mimeType, ok: true, width: detected.width };
}

export function identityImageExtension(mimeType: ClubMediaMimeType) {
  return CLUB_MEDIA_MIME_EXTENSIONS[mimeType];
}
