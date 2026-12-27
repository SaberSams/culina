import { createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Workflow } from "@sabersams/culina-ui/workflows";
import { Calculator } from "@sabersams/culina-costing/calculator";
import "@sabersams/culina-ui/dashboard.css";
import "@sabersams/culina-ui/recipes.css";
import "@sabersams/culina-ui/reader.css";
import "./reference.css";

async function dispatch(command, input) {
  try {
    const response = await fetch("/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command, input: input instanceof FormData ? [...input] : input }),
    });
    const result = await response.json();
    if (result.ok) {
      const path = globalThis.location.pathname;
      if (command === "start" || command === "order")
        globalThis.location.assign(
          path +
            "?view=" +
            (command === "start" ? "counts" : "orders") +
            "&id=" +
            encodeURIComponent(result.id),
        );
      else globalThis.location.reload();
    }
    return result;
  } catch {
    return { ok: false, message: "Unable to confirm the change. Refresh to check the record." };
  }
}
function Mounted({ target, Component, props }) {
  useEffect(() => {
    target.dataset.mounted = "true";
  }, [target]);
  return createElement(Component, props);
}
for (const target of document.querySelectorAll("[data-widget]")) {
  const Component = target.dataset.widget === "workflow" ? Workflow : Calculator;
  createRoot(target).render(
    createElement(Mounted, {
      target,
      Component,
      props: { ...JSON.parse(target.dataset.props), dispatch },
    }),
  );
}
for (const form of document.querySelectorAll("[data-command]")) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = new FormData(form);
    const fields = form.querySelector("fieldset");
    fields.disabled = true;
    const result = await dispatch(form.dataset.command, input);
    fields.disabled = false;
    if (!result.ok) {
      const message = form.querySelector("[role=alert]") ?? document.createElement("p");
      message.setAttribute("role", "alert");
      message.textContent = result.message;
      form.append(message);
    }
  });
}
