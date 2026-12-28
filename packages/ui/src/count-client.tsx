/** Captures scanner and camera input, loose quantities and the final inventory review. */
"use client";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { createScanQueue } from "@sabersams/culina-kitchen/scan-queue";
import type { CountDetail, CountIngredient } from "@sabersams/culina-kitchen";
import { compatibleUnits, formatQuantity } from "@sabersams/culina-core/units";
import { Field, DataTable, type Result, type FormAction } from "./controls.js";
// Bind authorized host callbacks once at module scope so draft state survives rerenders.
export function bindCountClient({
  barcodeHref = "/admin/inventory/barcodes",
  submitScan,
  removeScan,
  saveLoose,
  finishCount,
  stockName,
}: {
  barcodeHref?: string;
  submitScan: (id: string, scan: string, raw: string) => Promise<Result>;
  removeScan: (data: FormData) => Promise<void>;
  saveLoose: FormAction;
  finishCount: FormAction;
  stockName: string;
}) {
  type CameraDetector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
  type CameraCtor = new (options?: { formats?: string[] }) => CameraDetector;
  function CountClient({
    data,
    ingredients,
    isOwner,
  }: {
    data: Omit<CountDetail, "session"> & {
      session: Pick<CountDetail["session"], "id" | "location_name" | "shift_close" | "status">;
    };
    ingredients: CountIngredient[];
    isOwner: boolean;
  }) {
    const open = data.session.status === "open" && isOwner;
    const [code, setCode] = useState("");
    const [message, setMessage] = useState("");
    const [messageOk, setMessageOk] = useState(true);
    const [pending, setPending] = useState(0);
    const [failedCode, setFailedCode] = useState("");
    const [sound, setSound] = useState(false);
    const audio = useRef<AudioContext | null>(null);
    function beep(failed: boolean) {
      const ctx = audio.current;
      if (!ctx || ctx.state !== "running") return;
      const tone = ctx.createOscillator(),
        gain = ctx.createGain();
      tone.frequency.value = failed ? 220 : 880;
      gain.gain.value = 0.035;
      tone.connect(gain).connect(ctx.destination);
      tone.start();
      tone.stop(ctx.currentTime + (failed ? 0.25 : 0.07));
    }
    const [queue] = useState(() =>
      createScanQueue(
        ({ id, code }: { id: string; code: string }) => submitScan(data.session.id, id, code),
        (event: { pending: number; failed: boolean; code?: string; message?: string }) => {
          setPending(event.pending);
          setFailedCode(event.failed ? (event.code ?? "") : "");
          if (event.message) {
            setMessage(event.message);
            setMessageOk(!event.failed);
            beep(event.failed);
          }
        },
      ),
    );
    useEffect(() => {
      const warn = (event: BeforeUnloadEvent) => {
        if (queue.size()) {
          event.preventDefault();
          event.returnValue = true;
        }
      };
      window.addEventListener("beforeunload", warn);
      return () => {
        window.removeEventListener("beforeunload", warn);
        void audio.current?.close();
      };
    }, [queue]);
    const barcodeInput = useRef<HTMLInputElement>(null);
    const video = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const loopRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const [cameraOn, setCameraOn] = useState(false);
    const [manualIngredient, setManualIngredient] = useState(ingredients[0]?.id ?? "");
    const [manualUnit, setManualUnit] = useState(ingredients[0]?.preferred_unit ?? "");
    const [manualState, manualAction, manualPending] = useActionState(saveLoose, {
      ok: false,
      message: "",
    });
    const [finishState, finishAction, finishPending] = useActionState(finishCount, {
      ok: false,
      message: "",
    });
    const [confirm, setConfirm] = useState(false);
    const selected = ingredients.find((i) => i.id === manualIngredient);
    const stopCamera = useCallback(() => {
      if (loopRef.current) {
        clearInterval(loopRef.current);
        loopRef.current = null;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (video.current) video.current.srcObject = null;
      setCameraOn(false);
    }, []);
    useEffect(
      () => () => {
        if (loopRef.current) clearInterval(loopRef.current);
        streamRef.current?.getTracks().forEach((t) => t.stop());
      },
      [],
    );
    function scan(value: string) {
      const barcode = value.trim();
      if (!open || !barcode || finishPending) return;
      // Clear synchronously so the previous request cannot wipe the next scanner keystrokes.
      setCode("");
      setConfirm(false);
      queue.add({ id: crypto.randomUUID(), code: barcode });
      barcodeInput.current?.focus();
    }
    async function startCamera() {
      if (!open) return;
      const Detector = (window as unknown as { BarcodeDetector?: CameraCtor }).BarcodeDetector;
      if (!Detector) {
        setMessage(
          "Camera barcode detection is not available in this browser. Use a Bluetooth/USB scanner or enter the code.",
        );
        setMessageOk(false);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setMessage("Camera access requires a secure HTTPS or localhost connection.");
        setMessageOk(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
        });
        streamRef.current = stream;
        setCameraOn(true);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (!video.current) {
          stopCamera();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new Detector();
        let reading = false;
        loopRef.current = setInterval(async () => {
          if (reading || !video.current) return;
          reading = true;
          try {
            const found = await detector.detect(video.current);
            if (found[0]?.rawValue) {
              const value = found[0].rawValue;
              stopCamera();
              scan(value);
            }
          } catch {
            stopCamera();
            setMessage("Camera scan failed. You can use the barcode input instead.");
            setMessageOk(false);
          } finally {
            reading = false;
          }
        }, 350);
      } catch {
        stopCamera();
        setMessage("Camera permission was denied or the camera could not be started.");
        setMessageOk(false);
      }
    }
    const counted = new Set(data.totals.map((t) => t.ingredient_id));
    const missing =
      open && data.session.shift_close ? ingredients.filter((i) => !counted.has(i.id)) : [];
    const count = data.totals.length,
      scanCount = data.scans.filter((x) => !x.reversed_at).length;
    return (
      <>
        <div className="admin-workflow">
          <div>
            <strong>1</strong>
            <span>Scan containers</span>
          </div>
          <div>
            <strong>2</strong>
            <span>Add loose stock</span>
          </div>
          <div>
            <strong>3</strong>
            <span>Apply count</span>
          </div>
        </div>
        <section className="admin-metrics">
          <div className="admin-card">
            <p>Location</p>
            <strong>{data.session.location_name}</strong>
          </div>
          <div className="admin-card">
            <p>Full containers scanned</p>
            <strong>{scanCount}</strong>
          </div>
          <div className="admin-card">
            <p>Ingredients counted</p>
            <strong>
              {count}
              {open && data.session.shift_close ? " / " + ingredients.length : ""}
            </strong>
          </div>
          <div className="admin-card">
            <p>Status</p>
            <strong>{data.session.status}</strong>
          </div>
        </section>
        {open && (
          <section className="admin-card admin-highlight admin-scanner-card">
            <div className="admin-section-heading">
              <div>
                <h2>Scan a full container</h2>
                <p>
                  Keep the cursor in the scan box. Most Bluetooth/USB barcode readers type the code
                  and press Enter automatically. Scan each identical container individually.
                </p>
              </div>
              <span className="admin-badge">Step 1</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                scan(code);
              }}
              className="admin-scan-form"
            >
              <label className="admin-field">
                <span>Barcode / product code</span>
                <Field
                  ref={barcodeInput}
                  disabled={finishPending}
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="off"
                  inputMode="text"
                  placeholder="Scan barcode and press Enter"
                  aria-label="Scan full container barcode"
                />
              </label>
              <button
                className="admin-primary"
                type="submit"
                disabled={finishPending || !code.trim()}
              >
                Add container
              </button>
              <button
                className="admin-secondary"
                type="button"
                disabled={finishPending}
                onClick={cameraOn ? stopCamera : startCamera}
              >
                {cameraOn ? "Stop camera" : "Use tablet camera"}
              </button>
            </form>
            <p role="status">
              {pending} pending · {scanCount} saved
            </p>

            <label className="admin-check">
              <Field
                type="checkbox"
                checked={sound}
                onChange={(e) => {
                  if (e.target.checked && window.AudioContext) {
                    audio.current = new AudioContext();
                    void audio.current.resume();
                    setSound(true);
                  } else {
                    void audio.current?.close();
                    audio.current = null;
                    setSound(false);
                  }
                  barcodeInput.current?.focus();
                }}
              />
              Scan sounds
            </label>
            {failedCode && (
              <div role="alert">
                Paused at {failedCode}. Check saved scans before skipping.
                <button
                  type="button"
                  className="admin-primary"
                  onClick={() => {
                    queue.retry();
                    barcodeInput.current?.focus();
                  }}
                >
                  Retry scan
                </button>
                <button
                  type="button"
                  className="admin-secondary"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Skip this pending scan? Check the saved list before applying.",
                      )
                    ) {
                      queue.skip();
                      setMessage("");
                      barcodeInput.current?.focus();
                    }
                  }}
                >
                  Skip scan
                </button>
              </div>
            )}
            {cameraOn && (
              <div className="admin-camera">
                <video ref={video} playsInline muted aria-label="Camera barcode preview" />
                <p>Point the rear camera at the printed barcode.</p>
              </div>
            )}
            {message && (
              <p
                role="status"
                className={messageOk ? "admin-notice-success" : "admin-notice-error"}
              >
                {message}
              </p>
            )}
            <p className="admin-tip">
              Unknown barcode? <a href={barcodeHref}>Register the container first</a>, then return
              to this count. Barcodes refer to a fixed net package size.
            </p>
          </section>
        )}
        {open && (
          <section className="admin-card">
            <div className="admin-section-heading">
              <div>
                <h2>Add partial or loose stock</h2>
                <p>
                  For open bags, partial bottles or loose ingredients. Enter <strong>0</strong> to
                  mark an ingredient with no scans as empty. Loose amounts are added to full
                  containers.
                  {data.session.shift_close
                    ? " Count every active ingredient to finish."
                    : " Unlisted ingredients stay unchanged."}
                </p>
              </div>
              <span className="admin-badge">Step 2</span>
            </div>
            {missing.length > 0 && (
              <details className="shift-missing">
                <summary>{missing.length} left to count · choose an ingredient</summary>
                <div className="admin-form-actions">
                  {missing.map((i) => (
                    <button
                      type="button"
                      key={i.id}
                      className="admin-secondary"
                      onClick={() => {
                        setManualIngredient(i.id);
                        setManualUnit(i.preferred_unit);
                        setConfirm(false);
                        requestAnimationFrame(() =>
                          document.getElementById("loose-stock")?.focus(),
                        );
                      }}
                    >
                      {i.name}
                    </button>
                  ))}
                </div>
              </details>
            )}
            <form
              onSubmit={() => setConfirm(false)}
              action={manualAction}
              className="admin-form-grid"
            >
              <Field type="hidden" name="session_id" value={data.session.id} />
              <label className="admin-field">
                <span>Ingredient</span>
                <select
                  name="ingredient_id"
                  value={manualIngredient}
                  onChange={(e) => {
                    setManualIngredient(e.target.value);
                    setManualUnit(
                      ingredients.find((i) => i.id === e.target.value)?.preferred_unit ?? "",
                    );
                  }}
                >
                  {ingredients.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="admin-field">
                <span>Loose quantity</span>
                <Field
                  type="number"
                  id="loose-stock"
                  key={manualIngredient}
                  name="quantity"
                  required
                  min="0"
                  step="0.000001"
                  placeholder="0"
                />
              </label>
              <label className="admin-field">
                <span>Unit</span>
                <select
                  name="unit"
                  value={manualUnit}
                  onChange={(e) => setManualUnit(e.target.value)}
                >
                  {selected &&
                    compatibleUnits(
                      selected.unit,
                      selected.preferred_unit,
                      selected.package_unit,
                    ).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                </select>
              </label>
              <div className="admin-form-actions">
                <button className="admin-primary" disabled={manualPending || !ingredients.length}>
                  {manualPending ? "Saving…" : "Save loose count"}
                </button>
              </div>
              {manualState.message && (
                <p
                  role="status"
                  className={manualState.ok ? "admin-notice-success" : "admin-notice-error"}
                >
                  {manualState.message}
                </p>
              )}
            </form>
          </section>
        )}
        <section className="admin-card">
          <div className="admin-section-heading">
            <div>
              <h2>Review totals</h2>
              <p>
                {open
                  ? missing.length
                    ? missing.length +
                      " ingredients still need a count. Enter zero for anything empty."
                    : "Check the totals before applying. Any difference is a stock change, not an automatic waste entry."
                  : data.session.status === "completed"
                    ? "Saved quantities at the time of this count."
                    : "This count was cancelled. No stock was changed."}
              </p>
            </div>
            <span className="admin-badge">Step 3</span>
          </div>
          <div className="admin-table">
            <DataTable>
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th>Full containers</th>
                  <th>{data.session.status === "completed" ? "Before count" : "Current stock"}</th>
                  <th>Count total</th>
                </tr>
              </thead>
              <tbody>
                {data.totals.map((t) => (
                  <tr key={t.ingredient_id}>
                    <td>{t.ingredient_name}</td>
                    <td>
                      {t.containers}
                      {t.has_manual ? " + loose" : ""}
                    </td>
                    <td>
                      {formatQuantity(t.current_base, t.preferred_unit)}{" "}
                      {t.current_base === null ? "" : t.preferred_unit}
                    </td>
                    <td>
                      <strong>
                        {formatQuantity(t.total_base, t.preferred_unit)} {t.preferred_unit}
                      </strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
          {!data.totals.length && (
            <p className="admin-empty">
              Scan a container or add a manual count to see totals here.
            </p>
          )}
          {open && (
            <>
              <label className="admin-check admin-confirm">
                <Field
                  type="checkbox"
                  disabled={missing.length > 0 || pending > 0 || manualPending || cameraOn}
                  checked={confirm}
                  onChange={(e) => setConfirm(e.target.checked)}
                />
                <span>
                  I reviewed the {stockName} quantities. Apply these totals as the new balances.
                </span>
              </label>
              <form action={finishAction} className="admin-form-actions">
                <Field type="hidden" name="session_id" value={data.session.id} />
                <button
                  className="admin-primary"
                  type="submit"
                  name="mode"
                  value="complete"
                  disabled={
                    pending > 0 ||
                    manualPending ||
                    cameraOn ||
                    !!code.trim() ||
                    finishPending ||
                    !confirm ||
                    missing.length > 0 ||
                    count === 0
                  }
                >
                  {finishPending
                    ? "Applying…"
                    : data.session.shift_close
                      ? "Finish shift count"
                      : "Apply reviewed count"}
                </button>
                <button
                  className="admin-secondary"
                  type="submit"
                  name="mode"
                  value="cancel"
                  disabled={pending > 0 || cameraOn || manualPending || finishPending}
                  onClick={(e) => {
                    if (!window.confirm("Cancel this session without changing inventory?"))
                      e.preventDefault();
                  }}
                >
                  Cancel session
                </button>
              </form>
              {finishState.message && (
                <p
                  role="status"
                  className={finishState.ok ? "admin-notice-success" : "admin-notice-error"}
                >
                  {finishState.message}
                </p>
              )}
            </>
          )}
        </section>
        <section className="admin-card">
          <h2>Scan history</h2>
          <p>
            Each scan represents one full container, even when multiple containers share the same
            retail UPC. Undo an accidental double scan before applying.
          </p>
          <div className="admin-table">
            <DataTable>
              <thead>
                <tr>
                  <th>Scanned</th>
                  <th>Product</th>
                  <th>Barcode</th>
                  <th>Net quantity</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.scans.map((s) => (
                  <tr key={s.id}>
                    <td>{new Date(s.scanned_at).toLocaleTimeString()}</td>
                    <td>{s.ingredient_name}</td>
                    <td>
                      <code>{s.barcode}</code>
                    </td>
                    <td>
                      {s.package_quantity} {s.package_unit}
                    </td>
                    <td>{s.reversed_at ? "Undone" : "Counted"}</td>
                    <td>
                      {open && !s.reversed_at ? (
                        <form onSubmit={() => setConfirm(false)} action={removeScan}>
                          <Field name="session_id" type="hidden" value={data.session.id} />
                          <Field name="scan_id" type="hidden" value={s.id} />
                          <button className="admin-secondary">Undo scan</button>
                        </form>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
          {!data.scans.length && <p className="admin-empty">No container scans yet.</p>}
        </section>
      </>
    );
  }

  return CountClient;
}
