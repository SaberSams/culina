import type { ReactNode } from "react";
import "@sabersams/culina-ui/dashboard.css";
import "@sabersams/culina-ui/recipes.css";
import "@sabersams/culina-dashboard/shell.css";
import "./storefront.css";
export const metadata = { title: "Food business", description: "Menu and event schedule" };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
