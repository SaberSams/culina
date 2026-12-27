/** Serializes hardware and camera scans and keeps failed requests available for replay. */
export function createScanQueue(send, notify) {
  const items = [];
  let running = false,
    failed = false,
    task = Promise.resolve();
  const publish = (message = "") =>
    notify({ pending: items.length, failed, code: items[0]?.code, message });
  async function drain() {
    running = true;
    while (items.length) {
      let result;
      try {
        result = await send(items[0]);
      } catch {
        result = { ok: false, message: "Connection interrupted. Retry to verify this scan." };
      }
      // A timeout may occur after commit. Retrying the same ID prevents a second container.
      if (!result.ok) {
        failed = true;
        publish(result.message);
        break;
      }
      items.shift();
      publish(result.message);
    }
    running = false;
  }
  function start() {
    publish();
    if (!running && !failed) task = drain();
  }
  return {
    add(item) {
      items.push(item);
      if (!failed) start();
      else notify({ pending: items.length, failed, code: items[0].code });
    },
    retry() {
      if (!failed) return;
      failed = false;
      start();
    },
    skip() {
      if (!failed) return;
      items.shift();
      failed = false;
      start();
    },
    size: () => items.length,
    idle: () => task,
  };
}
