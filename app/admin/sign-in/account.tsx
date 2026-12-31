"use client";
import { createAuthClient } from "@neon/auth/next";
import { useState, type FormEvent } from "react";

export function SignOut() {
  const [error, setError] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          try {
            const { error } = await createAuthClient().signOut();
            if (!error) {
              window.location.replace("/admin/sign-in");
              return;
            }
          } catch {
            /* Keep sign-out available for retry. */
          }
          setError(true);
        }}
      >
        Sign out
      </button>
      {error && <span role="alert">Check your connection and retry sign-out.</span>}
    </>
  );
}

export function SignInForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const otp = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    setBusy(true);
    setNotice("");
    try {
      const client = createAuthClient();
      if (sent) {
        const { error } = await client.signIn.emailOtp({ email, otp });
        if (error) {
          setNotice("That code could not be verified. Check the code or request another.");
          return;
        }
        window.location.replace("/admin");
      } else {
        const { error } = await client.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
        if (error) {
          setNotice("Could not send a code. Check the address and try again.");
          return;
        }
        setSent(true);
      }
    } catch {
      setNotice("Could not reach the sign-in service. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="login-form" onSubmit={submit} method="post">
      <label>
        Email address
        <input
          type="email"
          autoComplete="email"
          required
          value={email}
          readOnly={sent}
          onChange={(e) => setEmail(e.target.value.trim())}
        />
      </label>
      {sent && (
        <label>
          Code sent by email
          <input
            name="code"
            required
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={12}
          />
        </label>
      )}
      {notice && <p role="alert">{notice}</p>}
      <button type="submit" disabled={busy}>
        {busy ? "Please wait…" : sent ? "Sign in" : "Email me a code"}
      </button>
      {sent && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setSent(false);
            setNotice("");
          }}
        >
          Use another email or request a new code
        </button>
      )}
    </form>
  );
}
