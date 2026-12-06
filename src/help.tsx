import React, { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpenCheck, CheckCircle2, Circle, Compass, HelpCircle, Search, Sparkles, ExternalLink } from "lucide-react";
import { SectionHeading, useApp } from "./ui";
import { guides, glossary, faqs, roleGuideLabels, guideRoleOf, type GuideRole } from "../shared/guide";

/* "Learn Vestry": step-by-step guides chosen for the signed-in person's role, a module glossary and FAQs. */
const storeKey = (user: string) => `vestry-guides-done:${user}`;
function loadDone(user: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(storeKey(user)) || "[]");
  } catch {
    return [];
  }
}
function saveDone(user: string, ids: string[]) {
  try {
    localStorage.setItem(storeKey(user), JSON.stringify(ids));
  } catch {
    /* storage unavailable: progress lasts for this visit */
  }
}

export function HelpCenter({ available }: { available: (page: string) => boolean }) {
  const { session, navigate } = useApp();
  const mine = guideRoleOf(session.user.role);
  const [role, setRole] = useState<GuideRole>(mine);
  const [q, setQ] = useState("");
  const list = useMemo(
    () =>
      guides.filter(
        (g) =>
          (g.roles === "all" || g.roles.includes(role)) &&
          (!q || (g.title + " " + g.summary + " " + g.module + " " + g.steps.map((s) => s.title + " " + s.detail).join(" ")).toLowerCase().includes(q.toLowerCase())),
      ),
    [role, q],
  );
  const [active, setActive] = useState<string>(list[0]?.id || guides[0].id);
  const [done, setDone] = useState<string[]>(() => loadDone(session.user.id));
  const guide = list.find((g) => g.id === active) || list[0];
  const idx = guide ? list.indexOf(guide) : -1;
  const doneHere = list.filter((g) => done.includes(g.id)).length;
  const pct = list.length ? Math.round((doneHere / list.length) * 100) : 0;
  const toggle = (id: string) => {
    const next = done.includes(id) ? done.filter((x) => x !== id) : [...done, id];
    setDone(next);
    saveDone(session.user.id, next);
  };
  // "Fr. Thomas Kurian" → "Fr. Thomas"; "Anna Mathew" → "Anna".
  const parts = session.user.name.trim().split(/\s+/);
  const first = parts[0]?.endsWith(".") && parts[1] ? `${parts[0]} ${parts[1]}` : parts[0];
  return (
    <>
      <SectionHeading eyebrow="LEARN VESTRY" title={`Welcome, ${first}${first.endsWith(".") ? "" : "."} Let's get you confident.`} description="Short, step-by-step guides picked for your role. Follow them in order, or jump to what you need today." />
      <section className="panel help-hero">
        <div className="help-ring" style={{ ["--pct" as string]: pct }} role="img" aria-label={`${doneHere} of ${list.length} guides completed`}>
          <span>
            <strong>{pct}%</strong>
            <small>
              {doneHere}/{list.length} done
            </small>
          </span>
        </div>
        <div className="help-hero-text">
          <p className="eyebrow-small">
            <Sparkles size={13} /> Your role
          </p>
          <h2>{roleGuideLabels[mine].label}</h2>
          <p className="muted">{roleGuideLabels[mine].summary}</p>
        </div>
        <div className="help-controls">
          <label className="field compact">
            <span>Show guides for</span>
            <select
              value={role}
              onChange={(e) => {
                setRole(e.target.value as GuideRole);
                setActive("");
              }}
            >
              {(Object.keys(roleGuideLabels) as GuideRole[]).map((r) => (
                <option key={r} value={r}>
                  {roleGuideLabels[r].label}
                  {r === mine ? " (you)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="report-search">
            <Search size={16} />
            <input aria-label="Search the guides" placeholder="Search the guides" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
      </section>
      <div className="help-layout">
        <nav className="panel help-list" aria-label="Guides">
          {list.map((g, i) => (
            <button key={g.id} className={"help-item" + (guide?.id === g.id ? " active" : "")} aria-current={guide?.id === g.id ? "step" : undefined} onClick={() => setActive(g.id)}>
              <span className={"help-num" + (done.includes(g.id) ? " done" : "")}>{done.includes(g.id) ? <CheckCircle2 size={16} /> : i + 1}</span>
              <span>
                <strong>{g.title}</strong>
                <small>{g.module}</small>
              </span>
            </button>
          ))}
          {!list.length && <p className="muted small-pad">No guide matches “{q}”.</p>}
        </nav>
        {guide && (
          <article className="panel help-guide" key={guide.id}>
            <header>
              <p className="eyebrow-small">
                <Compass size={13} /> Guide {idx + 1} of {list.length} · {guide.module}
              </p>
              <h2>{guide.title}</h2>
              <p className="muted">{guide.summary}</p>
            </header>
            <ol className="help-steps">
              {guide.steps.map((s, i) => (
                <li key={s.title}>
                  <span className="help-step-num">{i + 1}</span>
                  <div>
                    <strong>{s.title}</strong>
                    <p>{s.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            {guide.tip && (
              <p className="help-tip">
                <Sparkles size={15} /> <span>{guide.tip}</span>
              </p>
            )}
            <footer className="help-actions">
              <button className={"button " + (done.includes(guide.id) ? "secondary" : "")} onClick={() => toggle(guide.id)} aria-pressed={done.includes(guide.id)}>
                {done.includes(guide.id) ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                {done.includes(guide.id) ? "Done" : "Mark as done"}
              </button>
              {role === mine && guide.page && available(guide.page) && (
                <button className="button secondary" onClick={() => navigate(guide.page!)}>
                  <ExternalLink size={16} /> Open {guide.page === "Platform" ? "Parish directory" : guide.page}
                </button>
              )}
              <span className="help-pager">
                <button className="icon-button" aria-label="Previous guide" disabled={idx <= 0} onClick={() => setActive(list[idx - 1].id)}>
                  <ArrowLeft size={18} />
                </button>
                <button className="icon-button" aria-label="Next guide" disabled={idx >= list.length - 1} onClick={() => setActive(list[idx + 1].id)}>
                  <ArrowRight size={18} />
                </button>
              </span>
            </footer>
          </article>
        )}
      </div>
      <section className="panel help-glossary">
        <div className="panel-heading">
          <h2>
            <BookOpenCheck size={18} /> What each module means
          </h2>
        </div>
        <div className="glossary-grid">
          {glossary.map((g) => (
            <div key={g.module} className="glossary-card">
              <strong>{g.module}</strong>
              <p>{g.what}</p>
              <small>{g.who}</small>
            </div>
          ))}
        </div>
      </section>
      <section className="panel help-faq">
        <div className="panel-heading">
          <h2>
            <HelpCircle size={18} /> Common questions
          </h2>
        </div>
        <div className="faq-list">
          {faqs.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
