import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type PersonalApiKey } from '../lib/api';

// API keys — the account calling from outside the app. A personal key acts as the account that
// minted it: runs it makes spend this account's own credits, through the same ledger as a run
// from here, under the same consumer terms. No partner record, agreement or billing account is
// involved; that is the separate B2B program on /partner.
//
// The raw key exists in exactly one place: the mint response, shown once in this pane until the
// holder leaves it. The list only ever carries prefixes.

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'earlier');

export function ApiKeysDetail({ anon }: { anon: boolean }) {
  const [keys, setKeys] = useState<PersonalApiKey[] | null>(null);
  const [max, setMax] = useState<number | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ apiKey: string; keyPrefix: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = () =>
    api.listApiKeys()
      .then((r) => { setKeys(r.keys); setMax(r.max); setLoadErr(null); })
      .catch((e: Error) => setLoadErr(e.message));

  useEffect(() => { if (!anon) void load(); }, [anon]);

  const live = keys?.filter((k) => k.status === 'active') ?? [];
  const atCap = max !== null && live.length >= max;

  async function mint() {
    setBusy(true);
    setErr(null);
    setCopied(false);
    try {
      const res = await api.mintApiKey(label.trim() || undefined);
      setFresh({ apiKey: res.apiKey, keyPrefix: res.key.keyPrefix });
      setLabel('');
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(prefix: string) {
    setErr(null);
    try {
      await api.revokeApiKey(prefix);
      if (fresh?.keyPrefix === prefix) setFresh(null);
      setConfirming(null);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function copy() {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh.apiKey);
      setCopied(true);
    } catch { /* clipboard unavailable — the key is still selectable text */ }
  }

  return (
    <>
      <h1>API keys</h1>
      <div className="sub">
        Call noema from your own scripts and agents. A key acts as you: every run it starts spends your own credits, the same as a run started here.
      </div>

      {anon ? (
        <div className="ac-panel">
          <div className="ac-panel-l">mint a key</div>
          <div className="ac-note mono">A key spends from an account, so it needs one — <Link to="/account" className="accent">sign in or create an account</Link> to mint a key.</div>
        </div>
      ) : (
        <>
          <div className="ac-panel">
            <div className="ac-panel-l">mint a key</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                className="cer-input"
                placeholder="label, e.g. laptop agent (optional)"
                aria-label="Key label"
                maxLength={64}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                style={{ flex: '1 1 220px' }}
              />
              <button className="btn" onClick={mint} disabled={busy || atCap}>{busy ? 'Minting…' : 'Mint key'}</button>
            </div>
            {atCap && <div className="ac-note mono">You hold {max} live keys, the most an account may. Revoke one to mint another.</div>}
            {err && <div className="warn">{err}</div>}
            {fresh && (
              <div className="warn" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                <div><b>Copy this now — it will never be shown again.</b></div>
                <code className="mono" style={{ userSelect: 'all', wordBreak: 'break-all' }}>{fresh.apiKey}</code>
                <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={copy}>{copied ? 'Copied' : 'Copy key'}</button>
              </div>
            )}
            {/* The one terms line: a personal key is covered by the consumer terms this account
                already accepted. The B2B API Customer Agreement is for partners, not for this. */}
            <div className="ac-note">
              Personal keys fall under the same <Link to="/legal/terms" className="accent">Terms &amp; Conditions</Link> as the rest of your account; nothing extra to sign.
            </div>
          </div>

          <div className="ac-panel">
            <div className="ac-panel-l">your keys{max !== null ? ` · ${live.length} of ${max} live` : ''}</div>
            {loadErr ? (
              <div className="warn">Couldn't load your keys — {loadErr}</div>
            ) : keys === null ? (
              <div className="ac-note mono">Loading your keys…</div>
            ) : keys.length === 0 ? (
              <div className="ac-note mono">no keys yet — mint one above.</div>
            ) : (
              keys.map((k) => (
                <div className="ac-session" key={k.keyPrefix} data-key={k.keyPrefix}>
                  <div className="ac-sess-main">
                    <b>{k.label ?? 'unlabelled key'}</b>
                    <span className="mono">{k.keyPrefix}… · minted {fmtDate(k.natum)}</span>
                  </div>
                  {k.status === 'inactive' ? (
                    <span className="ac-sess-state">revoked</span>
                  ) : confirming === k.keyPrefix ? (
                    <>
                      <button className="btn ghost danger sm" onClick={() => revoke(k.keyPrefix)}>Revoke for good</button>
                      <button className="btn ghost sm" onClick={() => setConfirming(null)}>Keep</button>
                    </>
                  ) : (
                    <button className="btn ghost danger sm" onClick={() => setConfirming(k.keyPrefix)}>Revoke</button>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      <div className="ac-panel">
        <div className="ac-panel-l">using a key</div>
        <div className="sub">Send it in the <code className="mono">x-api-key</code> header:</div>
        <pre className="mono" style={{ background: 'var(--surface-2, #131619)', padding: 'var(--s3)', borderRadius: 'var(--radius)', overflowX: 'auto', margin: '8px 0 0', fontSize: 'var(--fs-xs)' }}>
{`curl https://noema.art/v1/me/status \\
  -H "x-api-key: ${fresh?.apiKey ?? 'YOUR_API_KEY'}"`}
        </pre>
        <div className="ac-note">
          Full API reference: <a href="/v1/openapi.json" target="_blank" rel="noreferrer" className="accent">/v1/openapi.json</a>. Revoking a key stops it on its next request.
        </div>
      </div>
    </>
  );
}
