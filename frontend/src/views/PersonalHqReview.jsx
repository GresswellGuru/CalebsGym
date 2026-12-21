import { useStore } from '../store/useStore.js'
import { useState } from 'react'
import { api } from '../lib/api.js'
import { copyText } from '../lib/clipboard.js'
import { t } from '../lib/i18n.js'
import { Button, TextArea } from '../components/ui.jsx'

const fields = [
  ['priority', () => t('Priority')],
  ['minimum', () => t('Minimum')],
  ['ideal', () => t('Ideal target')],
]

export default function PersonalHqReview() {
  const [proposal, setProposal] = useState('')
  const [review, setReview] = useState(null)
  const [approval, setApproval] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(action) {
    setBusy(true)
    setStatus('')
    try {
      let stageSync
      if (action === 'approve' && review?.before?.stage) {
        const result = await useStore.getState().syncNow()
        const { S } = useStore.getState()
        if (result.status !== 'ok' || result.pending || S.active) throw new Error('Finish syncing before approving the stage.')
        stageSync = { revision: S._rev, wid: S._wid ?? null }
        if (stageSync.revision !== review.revision || stageSync.wid !== review.wid) throw new Error('The synced revision changed. Review the proposal again.')
      }
      const result = await api('/api/personal-hq/review', {
        method: 'POST',
        body: JSON.stringify({ action, proposal: proposal.trim(), reviewId: review?.reviewId, stageSync }),
      })
      if (action === 'preview') setReview(result)
      else setApproval(result.approval)
    } catch (error) {
      setReview(null)
      setStatus(error.message || t('Something went wrong'))
    } finally {
      setBusy(false)
    }
  }

  return <div className="narrow connect">
    <h1>{t('Review a Personal HQ goal change')}</h1>
    <label>
      {t('Proposal from Personal HQ')}
      <TextArea value={proposal} rows={3} maxLength={4096} disabled={busy} autoComplete="off" spellCheck={false}
        onChange={event => { setProposal(event.target.value); setReview(null); setApproval(''); setStatus('') }} />
    </label>
    {!review && <Button disabled={busy || !proposal.trim()} onClick={() => submit('preview')}>{t('Review proposal')}</Button>}
    {review && <section>
      <h2>{review.before.label || review.before.name || t('Goal {0}', review.index + 1)}</h2>
      <p>{t('Profile revision {0}', review.revision)}</p>
      {review.before.stage && <p>{review.before.stage} → {review.after.stage}</p>}
      <dl>{fields.filter(([key]) => review.before[key] !== review.after[key]).map(([key, label]) =>
        <div key={key}><dt>{label()}</dt><dd>{review.before[key] ?? 0} → {review.after[key]}</dd></div>
      )}</dl>
      {!approval && <Button variant="primary" disabled={busy} onClick={() => submit('approve')}>{t('Approve this goal change')}</Button>}
    </section>}
    {approval && <section>
      <p>{t('Return this approval receipt to the Personal HQ conversation that proposed the change. The change takes effect when Personal HQ applies it.')}</p>
      <label>
        {t('Approval receipt')}
        <TextArea readOnly rows={3} value={approval} />
      </label>
      <Button onClick={async () => { if (await copyText(approval)) setStatus(t('Copied')) }}>{t('Copy')}</Button>
    </section>}
    {status && <p role="status">{status}</p>}
  </div>
}
