"use client";

import { useEffect, useState } from "react";
import { DashboardShell, DashboardPanel, Metrics } from "@sabersams/culina-dashboard";

const sections = [
  "Overview",
  "Inventory",
  "Purchasing",
  "Recipes",
  "Costing",
  "Production",
  "Menu & markets",
];
const links = sections.map((label) => ({ label, href: "#" + label.split(" ")[0].toLowerCase() }));
// One fictional market order. Quantities in grams and costs in cents per 100 g.
const ingredients = [
  { name: "Bread flour", stock: 3200, grams: 100, cents: 18 },
  { name: "Cherry tomatoes", stock: 720, grams: 40, cents: 65 },
  { name: "Olive oil", stock: 450, grams: 10, cents: 140 },
  { name: "Rosemary", stock: 36, grams: 1, cents: 300 },
];
const money = (cents: number) => "$" + (cents / 100).toFixed(2);
const cost = ingredients.reduce((sum, i) => sum + (i.cents * i.grams) / 100, 0);
const initial = { portions: 24, price: 600, stock: ingredients.map((i) => i.stock), prepared: 0 };

export default function Sandbox({
  connected,
  installer,
}: {
  connected: boolean;
  installer?: string | undefined;
}) {
  const [section, setSection] = useState(0);
  const [state, setState] = useState(initial);
  const { portions, price, stock, prepared } = state;
  useEffect(() => {
    const navigate = () => {
      const index = links.findIndex((link) => link.href === window.location.hash);
      if (index >= 0 || !window.location.hash) {
        setSection(Math.max(0, index));
        window.scrollTo(0, 0);
      }
    };
    navigate();
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  const need = ingredients.map((item, index) => Math.max(0, item.grams * portions - stock[index]));
  const missing = need.filter(Boolean).length;
  const ready = prepared === portions;
  const step = ready ? 6 : missing ? 2 : 5;
  const metrics = [
    { label: "Order size", value: portions + " slices" },
    { label: "Ingredients needed", value: ready ? 0 : missing },
    { label: "Cost per slice", value: money(cost) },
    { label: "Potential sales", value: money(price * portions) },
  ];
  const order = (
    <label>
      Order size · {portions} slices
      <input
        type="range"
        min="6"
        max="48"
        step="6"
        value={portions}
        disabled={ready}
        onChange={(e) => setState({ ...state, portions: Number(e.target.value) })}
      />
    </label>
  );
  const next = (
    <a className="go" href={links[step].href}>
      {ready ? "View market menu" : missing ? "Review shopping list" : "Start production"} →
    </a>
  );
  const rows = (
    <ul className="ingredients">
      {ingredients.map((item, i) => {
        const quantity =
          section === 3 ? item.grams * portions : section === 2 ? (ready ? 0 : need[i]) : stock[i];
        return (
          <li key={item.name}>
            <span>{item.name}</span>
            <strong>{quantity} g</strong>
            {section === 2 && quantity > 0 ? (
              <button
                onClick={() =>
                  setState({ ...state, stock: stock.map((s, j) => (j === i ? s + quantity : s)) })
                }
              >
                Receive {quantity} g
              </button>
            ) : section === 1 && !ready && need[i] > 0 ? (
              <a href="#purchasing">Short {need[i]} g</a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="sandbox">
      <DashboardShell
        brand="Culina"
        title={sections[section]}
        subtitle="Willow Kitchen · Sample data resets on reload"
        active={links[section].href}
        links={links}
        theme={{ accent: "#21735a", sidebar: "#102f2a" }}
        actions={
          <div className="tools">
            <button onClick={() => setState(initial)}>Reset demo</button>
            {connected && <a href="/admin">Admin sign-in</a>}
            {installer && <a href={installer}>Set up my website</a>}
          </div>
        }
      >
        {section === 0 && (
          <>
            <Metrics items={metrics} />
            <div className="order">
              <div>
                <small>SATURDAY MARKET · 09:00</small>
                <h2>Tomato & rosemary focaccia</h2>
                <p>
                  {ready
                    ? "Order packed for the market."
                    : missing
                      ? "Check the shortages before you bake."
                      : "All ingredients are in stock."}
                </p>
                {next}
              </div>
              <div className="loaf" aria-hidden="true" />
            </div>
            <DashboardPanel title="Order progress">
              <div className="steps">
                {[
                  ["Recipes", "Scale recipe"],
                  ["Purchasing", missing && !ready ? "Receive supplies" : "Supplies ready"],
                  ["Production", ready ? "Batch complete" : "Bake batch"],
                ].map(([label, title], i) => (
                  <a href={"#" + label.toLowerCase()} key={label}>
                    <small>
                      0{i + 1} / {label}
                    </small>
                    <strong>{title} →</strong>
                  </a>
                ))}
              </div>
            </DashboardPanel>
          </>
        )}
        {section === 1 && (
          <DashboardPanel title="Stock on hand">
            {rows}
            {next}
          </DashboardPanel>
        )}
        {section === 2 && (
          <DashboardPanel title="Shopping list">
            <p>Receive the shortfall for this order. Quantities update inventory immediately.</p>
            {rows}
            {!missing || ready ? next : null}
          </DashboardPanel>
        )}
        {section === 3 && (
          <DashboardPanel title="Tomato & rosemary focaccia">
            {order}
            {rows}
            <p>
              {ready
                ? "Reset the demo to plan another batch."
                : "Scale the recipe, then check stock for the new quantities."}
            </p>
            <a href="#inventory">Check inventory →</a>
          </DashboardPanel>
        )}
        {section === 4 && (
          <DashboardPanel title="Ingredient margin">
            <label>
              Price per slice · {money(price)}
              <input
                type="range"
                min="200"
                max="1000"
                step="25"
                value={price}
                onChange={(e) => setState({ ...state, price: Number(e.target.value) })}
              />
            </label>
            <Metrics
              items={[
                { label: "Batch ingredients", value: money(cost * portions) },
                { label: "Potential sales", value: money(price * portions) },
                { label: "After ingredients", value: money((price - cost) * portions) },
              ]}
            />
            <p>Illustrative costs exclude labor, overhead and packaging.</p>
            <a href="#menu">View menu pricing →</a>
          </DashboardPanel>
        )}
        {section === 5 && (
          <DashboardPanel title="Market prep">
            <p role="status">
              {ready
                ? prepared + " slices packed. Stock has been deducted."
                : missing
                  ? "Receive outstanding ingredients before baking."
                  : "Ready to bake " + portions + " slices."}
            </p>
            {ready || missing ? (
              next
            ) : (
              <button
                onClick={() =>
                  setState({
                    ...state,
                    prepared: portions,
                    stock: stock.map((s, i) => s - ingredients[i].grams * portions),
                  })
                }
              >
                Bake {portions} slices
              </button>
            )}
          </DashboardPanel>
        )}
        {section === 6 && (
          <DashboardPanel title="Saturday Market · 9 am – 1 pm">
            <div className="order">
              <div>
                <small>WILLOW KITCHEN</small>
                <h2>Tomato & rosemary focaccia</h2>
                <p>
                  {money(price)} per slice · {prepared} of {portions} packed
                </p>
                <a className="go" href="#costing">
                  Adjust price →
                </a>
              </div>
              <div className="loaf" aria-hidden="true" />
            </div>
          </DashboardPanel>
        )}
      </DashboardShell>
    </div>
  );
}
