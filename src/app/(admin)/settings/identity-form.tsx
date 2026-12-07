"use client";

import { useActionState, useMemo, useRef, useState } from "react";
import { submitKeepingInput } from "@/components/submit-keeping-input";
import { useToast } from "@/components/toast-provider";
import { inspectIdentityImage } from "@/lib/site/identity-image";
import { DEFAULT_BRAND_COLOR, brandPalette, type IdentityImageKind, type SchoolIdentity } from "@/lib/site/school-identity";
import { SITE_COVER_BUCKET } from "@/lib/site/site-cover";
import { createClient } from "@/lib/supabase/client";
import {
  discardIdentityImageUpload,
  finalizeIdentityImageUpload,
  prepareIdentityImageUpload,
  removeIdentityImage,
  saveSchoolIdentity,
  type IdentityImageCode,
  type SchoolIdentityState,
} from "./identity-actions";

export type IdentityFormLabels = {
  fields: Record<
    | "address"
    | "brand_color"
    | "email"
    | "facebook_url"
    | "founded_year"
    | "motto"
    | "official_name"
    | "phone"
    | "principal_name"
    | "short_name"
    | "website_url",
    string
  >;
  hints: { brand_color: string; official_name: string; short_name: string };
  groups: { contact: string; look: string; name: string };
  save: string;
  saving: string;
};

const initialState: SchoolIdentityState = { message: "", success: false };

// School colours that read well with white text; any other can be picked.
const PRESETS = ["#1f3a93", "#0f5132", "#8b1e2d", "#6b2fa3", "#0b6e8a", "#9a4d00", "#1f2937"];

export function SchoolIdentityForm({
  identity,
  labels,
  schoolName,
}: {
  identity: SchoolIdentity;
  labels: IdentityFormLabels;
  schoolName: string;
}) {
  const [state, formAction, pending] = useActionState(saveSchoolIdentity, initialState);
  const [color, setColor] = useState(identity.brand_color ?? DEFAULT_BRAND_COLOR);
  const palette = brandPalette(color);
  const field = (name: keyof IdentityFormLabels["fields"], props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="identity-field">
      <span>{labels.fields[name]}</span>
      <input
        aria-invalid={state.field === name ? true : undefined}
        defaultValue={(identity[name as keyof SchoolIdentity] as string | number | null) ?? ""}
        name={name}
        {...props}
      />
    </label>
  );

  return (
    <form className="identity-form" onSubmit={submitKeepingInput(formAction)}>
      <fieldset>
        <legend>{labels.groups.name}</legend>
        {field("official_name", { maxLength: 200, placeholder: schoolName })}
        <p className="identity-hint">{labels.hints.official_name}</p>
        <div className="identity-row">
          <div>
            {field("short_name", { maxLength: 60, placeholder: schoolName })}
            <p className="identity-hint">{labels.hints.short_name}</p>
          </div>
          {field("founded_year", { inputMode: "numeric", max: new Date().getFullYear(), min: 1800, type: "number" })}
        </div>
        {field("motto", { maxLength: 160 })}
        {field("principal_name", { maxLength: 120 })}
      </fieldset>

      <fieldset>
        <legend>{labels.groups.contact}</legend>
        {field("address", { maxLength: 300 })}
        <div className="identity-row">
          {field("phone", { inputMode: "tel", maxLength: 40, type: "tel" })}
          {field("email", { maxLength: 120, type: "email" })}
        </div>
        <div className="identity-row">
          {field("website_url", { maxLength: 200, placeholder: "https://", type: "text" })}
          {field("facebook_url", { maxLength: 200, placeholder: "https://facebook.com/…", type: "text" })}
        </div>
      </fieldset>

      <fieldset>
        <legend>{labels.groups.look}</legend>
        <div className="identity-color">
          <label className="identity-swatch-pick">
            <span className="sr-only">{labels.fields.brand_color}</span>
            <input name="brand_color" onChange={(event) => setColor(event.target.value)} type="color" value={color} />
          </label>
          <div className="identity-presets" role="group" aria-label={labels.fields.brand_color}>
            {PRESETS.map((preset) => (
              <button
                aria-label={preset}
                aria-pressed={preset === color}
                className="identity-preset"
                key={preset}
                onClick={() => setColor(preset)}
                style={{ background: preset }}
                type="button"
              />
            ))}
          </div>
          <span className="identity-color-sample" style={{ background: palette.base, color: palette.ink }}>
            {identity.short_name || schoolName}
          </span>
        </div>
        <p className="identity-hint">{labels.hints.brand_color}</p>
      </fieldset>

      <div className="identity-foot">
        {state.message ? (
          <span className="identity-msg" data-ok={state.success ? "true" : undefined} role="status">
            {state.message}
          </span>
        ) : (
          <span />
        )}
        <button className="btn btn-primary min-h-11" disabled={pending} type="submit">
          {pending ? labels.saving : labels.save}
        </button>
      </div>
    </form>
  );
}

export type IdentityImageLabels = {
  description: string;
  errors: Record<IdentityImageCode, string>;
  noImage: string;
  remove: string;
  removed: string;
  removing: string;
  replace: string;
  requirements: string;
  title: string;
  upload: string;
  uploaded: string;
  uploading: string;
};

// The crest or the cover photo: checked in the browser, uploaded straight to
// storage through a signed URL, then checked again on the server.
export function IdentityImageUploader({
  imageUrl,
  kind,
  labels,
}: {
  imageUrl: string | null;
  kind: IdentityImageKind;
  labels: IdentityImageLabels;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [url, setUrl] = useState(imageUrl);
  const [busy, setBusy] = useState<"remove" | "upload" | null>(null);

  function fail(code: IdentityImageCode) {
    toast.notify({ message: labels.errors[code] ?? labels.errors.uploadFailed, title: toast.labels.error, variant: "error" });
  }

  async function upload(file: File | undefined) {
    if (!file || busy) return;
    setBusy("upload");

    try {
      const inspection = inspectIdentityImage(await file.arrayBuffer(), file.type, kind);

      if (!inspection.ok) return fail(inspection.code);

      const prepared = await prepareIdentityImageUpload({ kind, mimeType: inspection.mimeType, size: file.size });

      if (!prepared.ok || !prepared.path || !prepared.uploadToken) return fail(prepared.ok ? "uploadFailed" : prepared.code);

      const { error } = await supabase.storage
        .from(SITE_COVER_BUCKET)
        .uploadToSignedUrl(prepared.path, prepared.uploadToken, file, { cacheControl: "3600", contentType: inspection.mimeType });

      if (error) {
        await discardIdentityImageUpload({ kind, path: prepared.path });
        return fail("uploadFailed");
      }

      const finalized = await finalizeIdentityImageUpload({ kind, path: prepared.path });

      if (!finalized.ok) return fail(finalized.code);

      setUrl(finalized.url ?? null);
      toast.notify({ message: labels.uploaded, title: toast.labels.success, variant: "success" });
    } catch {
      fail("uploadFailed");
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function remove() {
    if (busy) return;
    setBusy("remove");

    try {
      const result = await removeIdentityImage({ kind });

      if (!result.ok) return fail(result.code);

      setUrl(null);
      toast.notify({ message: labels.removed, title: toast.labels.success, variant: "success" });
    } catch {
      fail("removeFailed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="identity-image" data-kind={kind}>
      <div className="identity-image-preview">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- served by our own route
          <img alt={labels.title} src={url} />
        ) : (
          <span>{labels.noImage}</span>
        )}
      </div>
      <div className="min-w-0">
        <h3>{labels.title}</h3>
        <p className="identity-hint">{labels.description}</p>
        <p className="identity-hint">{labels.requirements}</p>
        <input
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={Boolean(busy)}
          onChange={(event) => void upload(event.target.files?.[0])}
          ref={inputRef}
          tabIndex={-1}
          type="file"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <button className="btn btn-primary min-h-10" disabled={Boolean(busy)} onClick={() => inputRef.current?.click()} type="button">
            {busy === "upload" ? labels.uploading : url ? labels.replace : labels.upload}
          </button>
          {url ? (
            <button className="btn btn-secondary min-h-10" disabled={Boolean(busy)} onClick={() => void remove()} type="button">
              {busy === "remove" ? labels.removing : labels.remove}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
