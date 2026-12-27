import type { ReactNode } from "react";
import "@sabersams/culina-ui/dashboard.css";
import "@sabersams/culina-ui/recipes.css";
import "@sabersams/culina-dashboard/shell.css";
import "../../../starter/app/storefront.css";
import "./demo.css";

export const metadata = { title: "Culina · Kitchen demo", robots: { index: false, follow: false } };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
