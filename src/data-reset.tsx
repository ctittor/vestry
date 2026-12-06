import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, DatabaseZap, GraduationCap, KeyRound, ShieldAlert, ShieldCheck, Trash2, History } from "lucide-react";
import { api, type Row } from "./api";
import { Empty, ErrorBox, Loading, Modal, SectionHeading, useData, useApp, date } from "./ui";
import { resetScopes, resetPhrase, type ResetScope } from "../shared/data-reset";

/*
 * Super administrator data management: two independent clear operations.
 * Server-enforced confirmation: review + single-use challenge → typed phrase → own password,
 * or the reset key configured on the server instead of the three steps.
 */
const send = (path: string, body: unknown, reason: string) =>
  api(path, { method: "POST", body: JSON.stringify(body), headers: { "X-Change-Reason": reason.slice(0, 200) } });
const icons: Record<ResetScope, React.ComponentType<{ size?: number }>> = { content: DatabaseZap, catechism: GraduationCap };

export function DataManagement() {
  const { session } = useApp();
  const [parish, setParish] = useState("");
  const { data, error, loading, reload } = useData("/admin/data-reset" + (parish ? "?tenant_id=" + parish : ""), [parish]);
  const [open, setOpen] = useState<ResetScope | null>(null);
  if (session.user.role !== "platform_admin")
    return <Empty title="Super administrator only" description="Only the super administrator can clear data." />;
  return (
    <>
      <SectionHeading
        eyebrow="DATA MANAGEMENT · SUPER ADMINISTRATOR"
        title="Start fresh, safely."
        description="Clear the content parishes have entered while keeping every account, parish and setting. The two clear options are independent of each other."
      />
      <ErrorBox error={error} />
      <div className="reset-intro panel">
        <ShieldAlert size={22} />
        <div>
          <strong>Deleting data is permanent.</strong>
          <p>Take a database backup first (see Backup and recovery in the documentation). Every reset is recorded with who did it, when, why and how much was removed.</p>
        </div>
        <label className="field compact">
          <span>Apply to</span>
          <select value={parish} onChange={(e) => setParish(e.target.value)}>
            <option value="">Every parish (entire system)</option>
            {data?.parishes?.map((p: Row) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.code})
              </option>
            ))}
          </select>
        </label>
      </div>
      {loading && !data ? (
        <Loading />
      ) : data ? (
        <>
          <div className="reset-grid">
            {(Object.keys(resetScopes) as ResetScope[]).map((s) => {
              const def = resetScopes[s];
              const Icon = icons[s];
              const counts = data.counts[s] || {};
              const totalRows = Object.values(counts).reduce((a: number, b) => a + Number(b), 0);
              return (
                <section key={s} className={"panel reset-card reset-" + s}>
                  <div className="reset-card-head">
                    <span className="reset-icon">
                      <Icon size={22} />
                    </span>
                    <div>
                      <h2>{def.title}</h2>
                      <p className="muted">{def.summary}</p>
                    </div>
                  </div>
                  <ul className="reset-counts">
                    {def.groups.map((g) => {
                      const n = g.tables.reduce((a, t) => a + Number(counts[t] || 0), 0);
                      return (
                        <li key={g.label}>
                          <span>{g.label}</span>
                          <strong>{n.toLocaleString("en-IN")}</strong>
                        </li>
                      );
                    })}
                  </ul>
                  <details className="reset-keeps">
                    <summary>
                      <ShieldCheck size={15} /> What is kept
                    </summary>
                    <ul>
                      {def.keeps.map((k) => (
                        <li key={k}>{k}</li>
                      ))}
                    </ul>
                  </details>
                  <button className="button danger" disabled={!totalRows} onClick={() => setOpen(s)}>
                    <Trash2 size={16} /> {totalRows ? `${def.title}…` : "Nothing to clear"}
                  </button>
                </section>
              );
            })}
          </div>
          <section className="panel">
            <div className="panel-heading">
              <h2>
                <History size={18} /> Reset history
              </h2>
            </div>
            {data.history.length ? (
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Reset history">
                <table>
                  <thead>
                    <tr>
                      <th>WHEN</th>
                      <th>WHAT</th>
                      <th>SCOPE</th>
                      <th>BY</th>
                      <th>METHOD</th>
                      <th>REASON</th>
                      <th>ROWS REMOVED</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((h: Row) => (
                      <tr key={h.id}>
                        <td>{date(h.created_at)}</td>
                        <td>{resetScopes[h.scope as ResetScope]?.title || h.scope}</td>
                        <td>{h.parish || "Entire system"}</td>
                        <td>{h.requested_by_name || "—"}</td>
                        <td>{h.method === "reset_key" ? "Reset key" : "3-step confirmation"}</td>
                        <td>{h.reason}</td>
                        <td>{Object.values(h.counts || {}).reduce((a: number, b) => a + Number(b), 0).toLocaleString("en-IN")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small-pad">No data has been cleared yet.</p>
            )}
          </section>
        </>
      ) : null}
      {open && data && (
        <ResetWizard
          scope={open}
          parish={parish ? data.parishes.find((p: Row) => p.id === parish) : null}
          counts={data.counts[open]}
          keyConfigured={data.reset_key_configured}
          onClose={() => setOpen(null)}
          onDone={reload}
        />
      )}
    </>
  );
}

function ResetWizard({
  scope,
  parish,
  counts,
  keyConfigured,
  onClose,
  onDone,
}: {
  scope: ResetScope;
  parish: Row | null;
  counts: Record<string, number>;
  keyConfigured: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const def = resetScopes[scope];
  const phrase = resetPhrase(scope);
  const [method, setMethod] = useState<"confirmation" | "reset_key">("confirmation");
  const [step, setStep] = useState(1);
  const [ack, setAck] = useState(false);
  const [challenge, setChallenge] = useState("");
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [resetKey, setResetKey] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Row | null>(null);
  const totalRows = Object.values(counts).reduce((a, b) => a + Number(b), 0);
  const where = parish ? parish.name : "every parish in the system";
  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const body =
        method === "reset_key"
          ? { scope, tenant_id: parish?.id || null, method, reason, reset_key: resetKey }
          : { scope, tenant_id: parish?.id || null, method, reason, challenge, phrase: typed, password };
      const r = await send("/admin/data-reset/run", body, reason);
      setResult(r);
      onDone();
    } catch (e: any) {
      setError(e.message);
      if (/expired|already used/i.test(e.message)) {
        setStep(1);
        setChallenge("");
      }
    } finally {
      setBusy(false);
    }
  };
  const begin = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await send("/admin/data-reset/challenge", { scope, tenant_id: parish?.id || null }, `Prepare ${def.title.toLowerCase()}`);
      setChallenge(r.challenge);
      setStep(2);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (result)
    return (
      <Modal title="Data cleared" onClose={onClose}>
        <div className="modal-body reset-done">
          <CheckCircle2 size={44} />
          <p>
            <strong>{Object.values(result.counts as Record<string, number>).reduce((a, b) => a + Number(b), 0).toLocaleString("en-IN")}</strong> rows were removed from {where}.
            {result.files_removed ? ` ${result.files_removed} stored archive files were deleted.` : ""}
            {result.files_failed ? ` ${result.files_failed} files could not be deleted and can be removed from storage manually.` : ""}
          </p>
          <p className="muted">Accounts, parishes and settings are unchanged. The reset is recorded in the history.</p>
          <button className="button" onClick={onClose}>
            Done
          </button>
        </div>
      </Modal>
    );
  const reasonOk = reason.trim().length >= 10;
  return (
    <Modal title={def.title} subtitle={`Applies to ${where}`} onClose={onClose}>
      <div className="modal-body reset-wizard">
        <div className="segmented" role="tablist" aria-label="Confirmation method">
          <button role="tab" aria-selected={method === "confirmation"} className={method === "confirmation" ? "selected" : ""} onClick={() => setMethod("confirmation")}>
            <ShieldCheck size={15} /> 3-step confirmation
          </button>
          <button role="tab" aria-selected={method === "reset_key"} className={method === "reset_key" ? "selected" : ""} onClick={() => setMethod("reset_key")}>
            <KeyRound size={15} /> Reset key
          </button>
        </div>
        <p className="notice warn">
          <AlertTriangle size={16} /> {totalRows.toLocaleString("en-IN")} rows will be permanently deleted from {where}. This cannot be undone.
        </p>
        <label className="field">
          <span>Reason for clearing (recorded) *</span>
          <input value={reason} maxLength={500} placeholder="e.g. Removing pilot test data before go-live" onChange={(e) => setReason(e.target.value)} />
        </label>
        {method === "confirmation" ? (
          <>
            <ol className="reset-steps" aria-label="Confirmation steps">
              {["Review", "Type phrase", "Password"].map((label, i) => (
                <li key={label} className={step > i + 1 ? "done" : step === i + 1 ? "current" : ""}>
                  <span>{i + 1}</span> {label}
                </li>
              ))}
            </ol>
            {step === 1 && (
              <>
                <ul className="reset-counts compact">
                  {def.groups.map((g) => (
                    <li key={g.label}>
                      <span>{g.label}</span>
                      <strong>{g.tables.reduce((a, t) => a + Number(counts[t] || 0), 0).toLocaleString("en-IN")}</strong>
                    </li>
                  ))}
                </ul>
                <label className="inline-check">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                  <span>I have a backup, and I understand this permanently deletes the data listed above.</span>
                </label>
                <button className="button danger" disabled={!ack || !reasonOk || busy} onClick={begin}>
                  Continue to step 2
                </button>
              </>
            )}
            {step === 2 && (
              <>
                <label className="field">
                  <span>
                    Type <code className="ref-code">{phrase}</code> to confirm
                  </span>
                  <input value={typed} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} onPaste={(e) => e.preventDefault()} />
                </label>
                <button className="button danger" disabled={typed !== phrase} onClick={() => setStep(3)}>
                  Continue to step 3
                </button>
              </>
            )}
            {step === 3 && (
              <>
                <label className="field">
                  <span>Your super administrator password</span>
                  <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </label>
                <button className="button danger" disabled={!password || !reasonOk || busy} onClick={run}>
                  <Trash2 size={16} /> {busy ? "Clearing…" : "Clear permanently"}
                </button>
              </>
            )}
          </>
        ) : keyConfigured ? (
          <>
            <label className="field">
              <span>Reset key</span>
              <input type="password" autoComplete="off" value={resetKey} onChange={(e) => setResetKey(e.target.value)} />
            </label>
            <label className="inline-check">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              <span>I have a backup, and I understand this cannot be undone.</span>
            </label>
            <button className="button danger" disabled={!resetKey || !ack || !reasonOk || busy} onClick={run}>
              <Trash2 size={16} /> {busy ? "Clearing…" : "Clear with reset key"}
            </button>
          </>
        ) : (
          <p className="notice">
            <KeyRound size={16} /> No reset key is configured. A server administrator can set <code>DATA_RESET_KEY</code> (at least 24 characters) in the environment and restart Vestry. Until then, use the 3-step confirmation.
          </p>
        )}
        {!reasonOk && reason.length > 0 && <p className="muted">The reason needs at least 10 characters.</p>}
        <ErrorBox error={error} />
      </div>
    </Modal>
  );
}
