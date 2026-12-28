export default function Unavailable() {
  return (
    <main className="storefront">
      <h1>Settings unavailable</h1>
      <p>Check that you signed in with an active owner account.</p>
      <a className="store-button" href="/admin">
        Return to administration
      </a>
    </main>
  );
}
