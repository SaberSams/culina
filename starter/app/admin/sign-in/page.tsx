export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in · Administration" };

function guidance(reason: string | string[] | undefined) {
  switch (reason) {
    case "membership":
      return "GitHub verified your account, but it has no active membership here. Try the invited account or ask the administrator to check your numeric GitHub ID.";
    case "database":
      return "The dashboard could not check membership. Retry shortly. If this continues, ask the administrator to check the database connection, migrations and stock location.";
    case "oauth":
      return "GitHub sign-in did not finish. Start again from this site. If this continues, ask the administrator to check the GitHub app and callback URL.";
    default:
      return "Sign-in was not accepted. Contact the business administrator.";
  }
}

export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string; reason?: string | string[] }>;
}) {
  const { denied, reason } = await searchParams;
  return (
    <main className="storefront">
      <h1>Administration</h1>
      {denied === "1" && <p role="alert">{guidance(reason)}</p>}
      <p>Sign in with an authorized GitHub account.</p>
      <a className="store-button" href="/auth/login">
        Sign in with GitHub
      </a>
      <p>
        <a href="/">Return to storefront</a>
      </p>
    </main>
  );
}
