import { Storefront } from "../public-shell.tsx";
import { storage } from "../../lib/runtime.ts";
import type { market } from "@sabersams/culina-catalog/listings";
export const dynamic = "force-dynamic";
export default async function Schedule() {
  const { config, publicView } = await storage();
  const markets: ReturnType<typeof market>[] = (await publicView()).markets;
  return (
    <Storefront name={config.name} accent={config.accent}>
      <h1>Upcoming markets</h1>
      <p>Times shown in {config.timeZone}.</p>
      {!markets.length && <p>Check back for upcoming events.</p>}
      <div className="store-grid">
        {markets.map((event, index) => (
          <article className="store-card" key={event.date + event.name + index}>
            <time dateTime={event.date}>{event.date}</time>
            <h2>{event.name}</h2>
            <p>
              {event.start} – {event.end}
            </p>
            <p>{event.address}</p>
          </article>
        ))}
      </div>
    </Storefront>
  );
}
