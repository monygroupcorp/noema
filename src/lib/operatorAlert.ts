// =============================================================================
// operatorAlert — one failed run, named for whoever is watching the fleet
// =============================================================================
//
// `ActumCompletor.fail()` is the one choke point every failure rail reaches (webhook,
// expiry reaper, warm-pod line, owner cancel, sync cursor) — so this is emitted from
// exactly one place for every failed run, however it failed. It answers four questions
// an operator reading a stream of these needs, not a payer reading one run's own status:
// which flow, where in its lifecycle, which closed failure class, and whether the
// reservation came back.
//
// Emitted the same way `wide.ts` already emits `WideEvent` — a structured stdout-JSON
// line (the surface a log-based alerting pipeline watches) plus a bus event, so a future
// admin-channel adapter (Telegram, Slack) can subscribe without `fail()` knowing it
// exists. Kept separate from `WideEvent`: that one is an analytics record read in bulk;
// this one is sized and shaped to be read one at a time, as an alert.
// =============================================================================

import { bus } from './bus.js'
import { failureClass, failureStage, type FailureStage } from './retryVerdict.js'

export interface OperatorAlert {
  event:       'operator_alert'
  ts:          string
  actumId:     string
  modusId:     string
  modusNomen?: string
  stage?:      FailureStage
  errorClass:  string
  refund:      string   // bigint as string
  message:     string
}

export function buildOperatorAlert(params: {
  actumId:     string
  modusId:     string
  modusNomen?: string
  refund:      string
  error:       string
}): OperatorAlert {
  return {
    event:       'operator_alert',
    ts:          new Date().toISOString(),
    actumId:     params.actumId,
    modusId:     params.modusId,
    modusNomen:  params.modusNomen,
    stage:       failureStage(params.error),
    errorClass:  failureClass(params.error),
    refund:      params.refund,
    message:     params.error,
  }
}

export function emitOperatorAlert(alert: OperatorAlert): void {
  process.stdout.write(JSON.stringify({ ...alert, level: 'error', component: 'operator-alert' }) + '\n')
  bus.emit('operator.alert', alert)
}
