import { useMemo, useState } from 'react';
import { PROVIDERS, validKey, keyProblem } from './providers.js';
import { SAMPLES } from './samples.js';

// Drop spaces, newlines and invisible/non-ASCII characters that sneak in when copying keys.
const cleanKey = (v) => v.replace(/[^\x21-\x7E]/g, '');

const POOL = 6; // max concurrent API requests

const initialCfg = () =>
  Object.fromEntries(
    Object.entries(PROVIDERS).map(([id, p]) => [
      id,
      { key: '', show: false, models: p.models, selected: p.models.slice(0, 2), loadingModels: false, note: '' },
    ]),
  );

async function runPool(tasks, size) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, tasks.length) }, async () => {
      while (i < tasks.length) await tasks[i++]();
    }),
  );
}

export default function App() {
  const [cfg, setCfg] = useState(initialCfg); // keys live in memory only
  const [custom, setCustom] = useState('');
  const [results, setResults] = useState({}); // `${rowId}|${targetId}` -> {status,tokens,error}
  const [ran, setRan] = useState({ rows: [], targets: [] });
  const [loading, setLoading] = useState(false);
  const [globalError, setGlobalError] = useState('');

  const patch = (id, v) => setCfg((c) => ({ ...c, [id]: { ...c[id], ...v } }));

  const targets = useMemo(
    () =>
      Object.entries(cfg).flatMap(([pid, c]) =>
        c.key.trim() ? c.selected.map((m) => ({ id: `${pid}|${m}`, pid, model: m })) : [],
      ),
    [cfg],
  );

  async function loadModels(pid) {
    const c = cfg[pid];
    if (!c.key.trim()) return patch(pid, { note: 'Enter a key first.' });
    if (keyProblem(pid, c.key.trim())) return patch(pid, { note: `✗ ${keyProblem(pid, c.key.trim())}` });
    if (!validKey(c.key.trim()))
      return patch(pid, { note: '✗ Key contains spaces or non-ASCII characters. Re-copy it from the provider.' });
    patch(pid, { loadingModels: true, note: '' });
    try {
      const list = await PROVIDERS[pid].listModels(c.key.trim());
      if (!list.length) throw new Error('No models returned.');
      setCfg((cur) => ({
        ...cur,
        [pid]: {
          ...cur[pid],
          models: list,
          selected: cur[pid].selected.filter((m) => list.includes(m)).length
            ? cur[pid].selected.filter((m) => list.includes(m))
            : list.slice(0, 1),
          loadingModels: false,
          note: `✓ Key works. ${list.length} models loaded.`,
        },
      }));
    } catch (e) {
      patch(pid, { loadingModels: false, note: `✗ ${e.message}` });
    }
  }

  function toggleModel(pid, m) {
    const sel = cfg[pid].selected;
    patch(pid, { selected: sel.includes(m) ? sel.filter((x) => x !== m) : [...sel, m] });
  }

  async function countAll() {
    if (!targets.length) {
      setGlobalError('Enter at least one API key and select at least one model.');
      return;
    }
    const wrong = targets.find((t) => keyProblem(t.pid, cfg[t.pid].key.trim()));
    if (wrong) {
      setGlobalError(`${PROVIDERS[wrong.pid].name}: ${keyProblem(wrong.pid, cfg[wrong.pid].key.trim())}`);
      return;
    }
    const bad = targets.find((t) => !validKey(cfg[t.pid].key.trim()));
    if (bad) {
      setGlobalError(`${PROVIDERS[bad.pid].name} key contains spaces or non-ASCII characters. Re-copy it from the provider.`);
      return;
    }
    setGlobalError('');
    const rows = [
      ...(custom.trim() ? [{ id: 'custom', label: 'Your text', text: custom }] : []),
      ...SAMPLES.map((s) => ({ id: `s${s.id}`, label: s.label, text: s.text })),
    ];
    setRan({ rows, targets });
    setLoading(true);
    const init = {};
    rows.forEach((r) => targets.forEach((t) => (init[`${r.id}|${t.id}`] = { status: 'loading' })));
    setResults(init);

    const tasks = rows.flatMap((r) =>
      targets.map((t) => async () => {
        const k = `${r.id}|${t.id}`;
        try {
          const tokens = await PROVIDERS[t.pid].count(cfg[t.pid].key.trim(), t.model, r.text);
          if (typeof tokens !== 'number') throw new Error('Unexpected response from API.');
          setResults((x) => ({ ...x, [k]: { status: 'done', tokens } }));
        } catch (e) {
          setResults((x) => ({ ...x, [k]: { status: 'error', error: e.message || 'Unknown error', kind: e.kind } }));
        }
      }),
    );
    await runPool(tasks, POOL);
    setLoading(false);
  }

  const label = (t) => `${PROVIDERS[t.pid].name} · ${t.model}`;
  const rowVals = (r) =>
    ran.targets.map((t) => results[`${r.id}|${t.id}`]).map((x) => (x?.status === 'done' ? x.tokens : null));
  const totals = ran.targets.map((t) =>
    ran.rows.reduce((n, r) => {
      const x = results[`${r.id}|${t.id}`];
      return n + (x?.status === 'done' ? x.tokens : 0);
    }, 0),
  );
  // Unique error per target, so the cause of a failure is always visible.
  const errors = ran.targets
    .map((t) => {
      const e = ran.rows.map((r) => results[`${r.id}|${t.id}`]).find((x) => x?.status === 'error');
      return e ? { t, msg: e.error } : null;
    })
    .filter(Boolean);

  return (
    <main className="container">
      <header>
        <h1>Token Counter</h1>
        <p className="sub">
          Count tokens with the official APIs of Anthropic, OpenAI and Gemini, and compare models side by side.
        </p>
      </header>

      <section className="card">
        <h2>1. API keys &amp; models</h2>
        <p className="hint">
          🔒 Keys stay in this tab's memory, are sent only to their own provider, and are never saved or logged.
          Add one or more — only providers with a key are used.
        </p>
        <div className="providers">
          {Object.entries(PROVIDERS).map(([pid, p]) => {
            const c = cfg[pid];
            return (
              <div key={pid} className="prov">
                <div className="prov-head">
                  <strong>{p.name}</strong>
                  <a href={p.keyUrl} target="_blank" rel="noreferrer noopener">
                    Get key
                  </a>
                </div>
                <div className="keybox">
                  <input
                    type="text"
                    className={c.show ? '' : 'masked'}
                    name={`tokenizer-${pid}-key`}
                    value={c.key}
                    onChange={(e) => patch(pid, { key: cleanKey(e.target.value), note: '' })}
                    placeholder={p.keyPlaceholder}
                    aria-label={p.keyLabel}
                    autoComplete="off"
                    data-form-type="other"
                    data-1p-ignore
                    spellCheck={false}
                    data-lpignore="true"
                    disabled={loading}
                  />
                  <button type="button" className="ghost" onClick={() => patch(pid, { show: !c.show })}>
                    {c.show ? 'Hide' : 'Show'}
                  </button>
                </div>
                <button
                  type="button"
                  className="ghost wide"
                  onClick={() => loadModels(pid)}
                  disabled={loading || c.loadingModels || !c.key.trim()}
                >
                  {c.loadingModels ? 'Checking…' : 'Verify key & load my models'}
                </button>
                {keyProblem(pid, c.key.trim()) && <div className="err">⚠ {keyProblem(pid, c.key.trim())}</div>}
                {c.note && <div className={c.note.startsWith('✓') ? 'ok' : 'err'}>{c.note}</div>}
                <div className="models">
                  {c.models.map((m) => (
                    <label key={m} className="chk">
                      <input
                        type="checkbox"
                        checked={c.selected.includes(m)}
                        onChange={() => toggleModel(pid, m)}
                        disabled={loading}
                      />
                      <span>{m}</span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2>2. Your text (optional)</h2>
        <textarea
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Type or paste any text to count its tokens alongside the samples…"
          rows={4}
          disabled={loading}
        />
        <div className="actions">
          <button className="primary" onClick={countAll} disabled={loading}>
            {loading ? (
              <>
                <span className="spinner" /> Counting…
              </>
            ) : (
              `Count Tokens (${targets.length} model${targets.length === 1 ? '' : 's'})`
            )}
          </button>
          <span className="muted">{custom.length} characters</span>
        </div>
        {globalError && (
          <div className="alert" role="alert">
            {globalError}
          </div>
        )}
      </section>

      <section className="card">
        <h2>3. Results &amp; comparison</h2>
        {!ran.rows.length ? (
          <ul className="samples">
            {SAMPLES.map((s) => (
              <li key={s.id} className="sample">
                <div>
                  <span className="label">{s.label}</span>
                  <pre>{s.text}</pre>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th className="textcol">Text</th>
                    {ran.targets.map((t) => (
                      <th key={t.id}>
                        <span className="prov-tag">{PROVIDERS[t.pid].name}</span>
                        <br />
                        {t.model}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ran.rows.map((r) => {
                    const vals = rowVals(r);
                    const nums = vals.filter((v) => v !== null);
                    const min = Math.min(...nums);
                    const max = Math.max(...nums);
                    return (
                      <tr key={r.id}>
                        <td className="textcol">
                          <span className="label">{r.label}</span>
                          <div className="snippet" title={r.text}>
                            {r.text}
                          </div>
                        </td>
                        {ran.targets.map((t, i) => {
                          const x = results[`${r.id}|${t.id}`];
                          const v = vals[i];
                          const cls = v !== null && max !== min ? (v === min ? 'min' : v === max ? 'max' : '') : '';
                          return (
                            <td key={t.id} className={`num ${cls}`}>
                              {x?.status === 'loading' && <span className="spinner dark" />}
                              {x?.status === 'error' && (
                                <span className="bad" title={x.error}>
                                  Error
                                </span>
                              )}
                              {v !== null && (
                                <>
                                  <strong>{v}</strong>
                                  <div className="bar">
                                    <i style={{ width: `${max ? (v / max) * 100 : 0}%` }} />
                                  </div>
                                </>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="textcol">
                      <strong>Total</strong>
                    </td>
                    {totals.map((n, i) => (
                      <td key={i} className="num">
                        <strong>{n || '—'}</strong>
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="hint legend">
              <span className="dot min" /> fewest tokens for that text · <span className="dot max" /> most tokens
            </p>
            {errors.length > 0 && (
              <div className="alert" role="alert">
                <strong>Some models failed:</strong>
                <ul>
                  {errors.map(({ t, msg }) => (
                    <li key={t.id}>
                      <b>{label(t)}</b>: {msg}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <footer>
        Counts include small provider-specific message overhead, so identical text differs across models.
      </footer>
    </main>
  );
}
