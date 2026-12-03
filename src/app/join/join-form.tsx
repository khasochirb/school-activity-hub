"use client";

import Link from "next/link";
import { submitKeepingInput } from "@/components/submit-keeping-input";
import { useActionState, useState } from "react";
import { ActionToast } from "@/components/toast-provider";
import { redeemInviteCode, type JoinState } from "./actions";

const initialState: JoinState = {
  message: "",
  success: false,
};

// Must equal the server's rule in actions.ts (`password.length < 8`); the
// join UX test pins both to the same number.
export const PASSWORD_MIN_LENGTH = 8;

export type JoinFormLabels = {
  confirmPassword: string;
  createAccount: string;
  creatingAccount: string;
  email: string;
  emailHint: string;
  hidePassword: string;
  inviteCode: string;
  inviteCodeFormat: string;
  inviteCodePlaceholder: string;
  parentLink: string;
  password: string;
  passwordRuleLength: string;
  passwordRuleMatch: string;
  showPassword: string;
};

export function JoinForm({ labels }: { labels: JoinFormLabels }) {
  const [state, formAction, pending] = useActionState(redeemInviteCode, initialState);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const longEnough = password.length >= PASSWORD_MIN_LENGTH;
  const matches = confirmPassword.length > 0 && password === confirmPassword;

  return (
    <form onSubmit={submitKeepingInput(formAction)} className="mt-5 flex flex-col gap-3">
      <ActionToast message={state.message} success={state.success} />
      <label className="flex flex-col gap-2 text-sm font-semibold text-slate-800">
        {labels.inviteCode}
        <input
          aria-describedby="join-code-format"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          className="h-12 rounded-md border px-3 font-mono text-base uppercase outline-none transition placeholder:font-sans placeholder:normal-case"
          name="invite_code"
          placeholder={labels.inviteCodePlaceholder}
          required
          spellCheck={false}
        />
        <span className="text-sm font-normal text-slate-600" id="join-code-format">
          {labels.inviteCodeFormat}
        </span>
      </label>
      <label className="flex flex-col gap-2 text-sm font-semibold text-slate-800">
        {labels.email}
        <input
          className="h-12 rounded-md border px-3 text-base outline-none transition"
          name="email"
          type="email"
          autoComplete="email"
          aria-describedby="join-email-hint"
          required
        />
        <span className="text-sm font-normal leading-6 text-slate-600" id="join-email-hint">
          {labels.emailHint}
        </span>
      </label>
      <PasswordField
        describedBy="join-password-rules"
        hideLabel={labels.hidePassword}
        id="join-password"
        label={labels.password}
        name="password"
        onChange={setPassword}
        showLabel={labels.showPassword}
        value={password}
      />
      <PasswordField
        describedBy="join-password-rules"
        hideLabel={labels.hidePassword}
        id="join-confirm-password"
        label={labels.confirmPassword}
        name="confirm_password"
        onChange={setConfirmPassword}
        showLabel={labels.showPassword}
        value={confirmPassword}
      />
      <ul className="flex flex-col gap-1 text-sm" id="join-password-rules">
        <PasswordRule met={longEnough} text={labels.passwordRuleLength} />
        <PasswordRule met={matches} text={labels.passwordRuleMatch} />
      </ul>
      {state.message ? (
        <p
          className={
            state.success
              ? "notice-box notice-success"
              : "notice-box notice-danger"
          }
          role="status"
        >
          {state.message}
          {state.parentCode ? (
            <>
              {" "}
              <Link className="font-semibold underline" href="/join/parent">
                {labels.parentLink}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      <SubmitButton
        pending={pending}
        createAccountLabel={labels.createAccount}
        creatingAccountLabel={labels.creatingAccount}
      />
    </form>
  );
}

function PasswordField({
  describedBy,
  hideLabel,
  id,
  label,
  name,
  onChange,
  showLabel,
  value,
}: {
  describedBy: string;
  hideLabel: string;
  id: string;
  label: string;
  name: string;
  onChange: (value: string) => void;
  showLabel: string;
  value: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      <label className="text-sm font-semibold text-slate-800" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input
          aria-describedby={describedBy}
          autoComplete="new-password"
          className="h-12 w-full rounded-md border px-3 pr-24 text-base outline-none transition"
          id={id}
          minLength={PASSWORD_MIN_LENGTH}
          name={name}
          onChange={(event) => onChange(event.target.value)}
          required
          type={visible ? "text" : "password"}
          value={value}
        />
        <button
          aria-controls={id}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 min-w-11 px-3 text-sm font-semibold text-[var(--primary-strong)]"
          onClick={() => setVisible((current) => !current)}
          type="button"
        >
          {visible ? hideLabel : showLabel}
        </button>
      </div>
    </div>
  );
}

function PasswordRule({ met, text }: { met: boolean; text: string }) {
  return (
    <li
      className={`flex items-center gap-2 ${met ? "font-semibold text-[var(--success)]" : "text-slate-600"}`}
      data-met={met}
    >
      <span aria-hidden="true">{met ? "✓" : "○"}</span>
      {text}
    </li>
  );
}

function SubmitButton({
  pending,
  createAccountLabel,
  creatingAccountLabel,
}: {
  pending: boolean;
  createAccountLabel: string;
  creatingAccountLabel: string;
}) {

  return (
    <button
      className="btn btn-primary min-h-12 w-full text-base disabled:cursor-not-allowed disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? creatingAccountLabel : createAccountLabel}
    </button>
  );
}
