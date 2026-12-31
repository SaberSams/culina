import { exampleMode } from "../lib/deployment.mjs";
import type { ReactNode } from "react";
import "../lib/ui/dashboard.css";
import "../lib/ui/recipes.css";
import "../lib/dashboard/shell.css";
import "./storefront.css";
export const metadata = { title: "Food business", description: "Menu and event schedule" };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {exampleMode() && (
          <aside className="example-note" aria-label="Example data">
            <span>Sample bakery · Fictional data · Read only</span>
            <a href="/">Storefront</a>
            <a href="/admin">Explore dashboard</a>
          </aside>
        )}
        {children}
      </body>
    </html>
  );
}
