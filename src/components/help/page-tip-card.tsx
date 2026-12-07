"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { HELP_STORAGE_PREFIX } from "@/lib/help/help-tips";

const CHANGE_EVENT = "sah-tips-change";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

function isDismissed(storageKey: string) {
  try {
    return window.localStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

// A short "how this page works" card. Shows until the person closes it;
// closing is remembered in this browser only. Never rendered on the server,
// so a closed tip doesn't flash on load.
export function PageTipCard({
  closeLabel,
  helpHref,
  helpLabel,
  steps,
  storageKey,
  title,
}: {
  closeLabel: string;
  helpHref: string | null;
  helpLabel: string;
  steps: string[];
  storageKey: string;
  title: string;
}) {
  const hidden = useSyncExternalStore(
    subscribe,
    () => isDismissed(storageKey),
    () => true,
  );

  if (hidden) return null;

  return (
    <aside className="page-tip" aria-label={title}>
      <span aria-hidden="true" className="page-tip-icon">
        ?
      </span>
      <div className="page-tip-body">
        <b>{title}</b>
        <ol>
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <div className="page-tip-actions">
          <button
            className="btn btn-secondary min-h-9 px-3"
            onClick={() => {
              try {
                window.localStorage.setItem(storageKey, "1");
              } catch {
                // Storage blocked: the tip closes for this visit only.
              }
              window.dispatchEvent(new Event(CHANGE_EVENT));
            }}
            type="button"
          >
            {closeLabel}
          </button>
          {helpHref ? (
            <Link className="page-tip-link" href={helpHref} prefetch={false}>
              {helpLabel}
            </Link>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

// Brings every closed tip back (from the Help page).
export function ResetTipsButton({ doneLabel, label }: { doneLabel: string; label: string }) {
  const anyClosed = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return Object.keys(window.localStorage).some((key) => key.startsWith(HELP_STORAGE_PREFIX));
      } catch {
        return false;
      }
    },
    () => true,
  );

  return (
    <button
      className="btn btn-secondary"
      disabled={!anyClosed}
      onClick={() => {
        try {
          Object.keys(window.localStorage)
            .filter((key) => key.startsWith(HELP_STORAGE_PREFIX))
            .forEach((key) => window.localStorage.removeItem(key));
        } catch {
          // Nothing stored.
        }
        window.dispatchEvent(new Event(CHANGE_EVENT));
      }}
      type="button"
    >
      {anyClosed ? label : doneLabel}
    </button>
  );
}
