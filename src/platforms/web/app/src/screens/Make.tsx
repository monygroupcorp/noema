import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIdentity } from '../state/identity';
import { api, type ModelCard, type ActivityRow } from '../lib/api';
import { tileBg, BASE_CARD_ID_BY_FAMILIA } from './Shelf';
import './make.css';

// The Make screen (simple-studio-design, look card 2026-12-22-bgf2hk, ruled "design passes"
// 2026-12-22): one screen — pick a model as a picture, type a prompt, pick a shape, Make —
// plus a results shelf of your last generations, also as pictures. A new, additive screen
// (reachable at /make); it does not replace the dashboard at /app or re-route the existing
// "+Start" pill (that still opens /chat, which one-tap-first-image's committed walk depends
// on) — folding the nav itself behind a "More" door, per the mockup's table, is a separate,
// bigger call this build does not make.
//
// Grounded in real reads, same as the mockup's own notes: model tiles use the public catalog
// (`GET /v1/models`), picturing `samples[0].url` when a model has one and Shelf's own
// deterministic id-gradient when it doesn't — no new sample pipeline. The results shelf uses
// `GET /v1/me/activity`'s `generation` rows, which (unlike `GET /v1/me/runs`) carry the
// produced image's URL.
//
// The Make button hands off to the existing single-flow runner (`/card`) with the prompt,
// shape and model pre-filled via query params — the same mechanism Shelf.tsx's "Use in a
// flow" button already uses (Card.tsx seeds any `aditus` field present in the query string).
// It is not yet a single-tap dispatcher: landing on /card still takes one more tap (Card's own
// Run button) to actually spend. Wiring that last hop away is follow-on work, not this
// checkpoint's claim.

const SHAPES = [
  { key: 'square', label: 'Square', width: 1024, height: 1024 },
  { key: 'portrait', label: 'Portrait', width: 832, height: 1216 },
  { key: 'wide', label: 'Wide', width: 1216, height: 832 },
] as const;

const MODEL_TILE_COUNT = 8;
const RESULT_TILE_COUNT = 8;

function makeHref(model: ModelCard | undefined, prompt: string, shape: (typeof SHAPES)[number]): string {
  const baseCardId = (model?.basis && BASE_CARD_ID_BY_FAMILIA[model.basis]) || 'flux-schnell';
  const q = new URLSearchParams();
  q.set('id', baseCardId);
  const fullPrompt = model?.trigger ? `${model.trigger}, ${prompt}`.trim() : prompt;
  if (fullPrompt) q.set('prompt', fullPrompt);
  if (model?.nomen) q.set('loraName', model.nomen);
  q.set('width', String(shape.width));
  q.set('height', String(shape.height));
  return `/card?${q.toString()}`;
}

function timeAgo(iso?: string): string {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0 || Number.isNaN(ms)) return '';
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

export function Make() {
  const navigate = useNavigate();
  const { ident } = useIdentity();
  const [models, setModels] = useState<ModelCard[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [shapeKey, setShapeKey] = useState<(typeof SHAPES)[number]['key']>('square');
  const [results, setResults] = useState<ActivityRow[] | null>(null);

  useEffect(() => {
    let live = true;
    api.listModels({ limit: MODEL_TILE_COUNT, sort: 'newest' }).then((p) => {
      if (!live) return;
      setModels(p.models);
      setSelectedId((cur) => cur ?? p.models[0]?.intellaId ?? null);
    }).catch(() => { if (live) setModels([]); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    api.listActivity({ limit: RESULT_TILE_COUNT }).then((p) => {
      if (live) setResults(p.activity.filter((r) => r.kind === 'generation' && r.door?.mediaUrl));
    }).catch(() => { if (live) setResults([]); });
    return () => { live = false; };
  }, []);

  const shape = SHAPES.find((s) => s.key === shapeKey)!;
  const selected = models?.find((m) => m.intellaId === selectedId);

  return (
    <div className="make-screen">
      <div className="make-topbar">
        <div className="make-brand"><span className="make-dot" /> Make</div>
        <div className="make-meter"><span className="m">bal</span> {ident.bal}</div>
      </div>

      <div className="make-panel">
        <textarea
          className="make-promptbox"
          placeholder="Describe what you want to make…"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />

        <div className="make-sectionlabel">Model</div>
        <div className="make-modelrow">
          {models === null ? (
            <div className="make-modelrow-loading">loading models…</div>
          ) : models.length === 0 ? (
            <div className="make-modelrow-loading">couldn’t reach the catalogue</div>
          ) : models.map((m) => {
            const sample = m.samples?.[0]?.url;
            return (
              <button
                key={m.intellaId}
                type="button"
                className={`make-modeltile${m.intellaId === selectedId ? ' selected' : ''}`}
                onClick={() => setSelectedId(m.intellaId)}
              >
                <div
                  className={`make-pic${sample ? '' : ' nosample'}`}
                  style={sample ? { backgroundImage: `url(${sample})` } : { background: tileBg(m.intellaId) }}
                />
                <div className="make-tilename">{m.nomen}</div>
              </button>
            );
          })}
        </div>

        <div className="make-sectionlabel">Shape</div>
        <div className="make-chiprow">
          {SHAPES.map((s) => (
            <button
              key={s.key}
              type="button"
              className={`make-chip${s.key === shapeKey ? ' active' : ''}`}
              onClick={() => setShapeKey(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="make-btn"
          disabled={!prompt.trim()}
          onClick={() => navigate(makeHref(selected, prompt.trim(), shape))}
        >
          Make
        </button>

        <div className="make-shelfhead">
          <div className="make-sectionlabel">Your results</div>
          <button type="button" className="make-seeall" onClick={() => navigate('/run')}>see all →</button>
        </div>
        <div className="make-resultshelf">
          {results === null ? (
            <div className="make-modelrow-loading">loading your results…</div>
          ) : results.length === 0 ? (
            <div className="make-modelrow-loading">nothing yet — your first Make lands here</div>
          ) : results.map((r) => (
            <a key={r.actumId} className="make-resulttile" href={r.door!.mediaUrl} target="_blank" rel="noreferrer">
              <img className="make-pic" src={r.door!.mediaUrl} alt={r.modusLabel ?? 'generation'} />
              <div className="make-tilemeta"><span>{timeAgo(r.settledAt ?? r.createdAt)}</span></div>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
