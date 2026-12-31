import { redirect } from "next/navigation";
import { exampleMode } from "../../../lib/deployment.mjs";
import { neonAuth } from "../../../lib/auth.ts";
import { SignInForm, SignOut } from "./account.tsx";

export const dynamic = "force-dynamic";
export default async function SignIn() {
  if (exampleMode()) redirect("/admin/overview");
  let state;
  try {
    const result = await neonAuth().getSession();
    state = result.error ? "unavailable" : result.data?.user ? "signed-in" : "ready";
  } catch {
    state = "unavailable";
  }
  return (
    <main className="storefront login">
      <h1>Staff sign-in</h1>
      {state === "unavailable" ? (
        <p role="alert">
          Sign-in is unavailable. Check the Neon Auth settings for this deployment.
        </p>
      ) : state === "signed-in" ? (
        <>
          <p>
            Signed in. If you cannot open the dashboard, ask the owner to check your membership.
          </p>
          <p>
            <a href="/admin">Open dashboard</a>
          </p>
          <SignOut />
        </>
      ) : (
        <>
          <p>Use the email associated with your staff account.</p>
          <SignInForm />
        </>
      )}
      <p>
        <a href="/">Back to storefront</a>
      </p>
    </main>
  );
}
