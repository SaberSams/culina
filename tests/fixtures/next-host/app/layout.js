import { createElement as h } from "react";
import "@sabersams/culina-ui/dashboard.css";
import "@sabersams/culina-ui/recipes.css";
import "@sabersams/culina-dashboard/shell.css";

export default function Layout({ children }) {
  return h("html", { lang: "en" }, h("body", null, children));
}
