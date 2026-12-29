export const save = "/admin/settings/save";

export function publicationForms(
  revision: number,
  sign: (kind: string, revision: number) => string,
) {
  const hidden = (kind: string) => (
    <>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="proof" value={sign(kind, revision)} />
    </>
  );
  const confirm = (kind: string, message: string, label: string) => (
    <form method="post" action={save}>
      {hidden(kind)}
      <label className="choice">
        <input type="checkbox" name="confirm" value="yes" required />
        {message}
      </label>
      <button type="submit">{label}</button>
    </form>
  );

  return { hidden, confirm };
}
