import type { ComponentProps, ReactNode } from "react";
// Keep native focus, Escape, form constraints and table semantics in both themes.
export function Dialog(props: ComponentProps<"dialog">) {
  return <dialog {...props} />;
}
export function Field(props: ComponentProps<"input">) {
  return <input {...props} />;
}
export function Notice({
  error = false,
  children,
  ...props
}: ComponentProps<"p"> & { error?: boolean }) {
  return (
    <p {...props} role={error ? "alert" : "status"}>
      {children}
    </p>
  );
}
export function DataTable(props: ComponentProps<"table">) {
  return <table {...props} />;
}
export type Portal = (child: ReactNode, target: Element) => ReactNode;
export type Result = { ok: boolean; message: string };
export type FormAction = (state: Result, form: FormData) => Promise<Result>;

/** Group related fields without owning submission or client state. */
export function FormSection({
  legend,
  children,
  ...props
}: ComponentProps<"fieldset"> & { legend: string }) {
  return (
    <fieldset {...props} data-culina-form="">
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
}

/** Keep wide tables scrollable by keyboard without widening the page. */
export function TableRegion({
  caption,
  children,
  ...props
}: ComponentProps<"table"> & { caption: string }) {
  return (
    <div className="culina-table" tabIndex={0} role="region" aria-label={caption}>
      <DataTable {...props}>
        <caption>{caption}</caption>
        {children}
      </DataTable>
    </div>
  );
}
