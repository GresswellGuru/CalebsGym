import { useState } from 'react'
import { classifyEvidence, eligibleEvidence } from '../../../api/coach/core/evidence.js'
import { useUI } from '../store/useUI.js'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { Button } from './ui.jsx'

export default function EvidenceClassification({ record, item, close }) {
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const [reason, setReason] = useState('')
  const [classification, setClassification] = useState('invalid')
  if (!item?.id) return null
  if (item.evidence && !eligibleEvidence(item)) return <p className="muted small">{t('Excluded from training evidence')} · {item.evidence.reason}</p>
  return <>
    {item.correctionConflict && <p className="muted small">{t('Excluded from training evidence')} · {t('Needs attention')}</p>}
    <details>
    <summary>{t('Exclude from training evidence')}</summary>
    <label className="measure-date"><span>{t('Classification')}</span>
      <select className="input" value={classification} onChange={e => setClassification(e.target.value)}>
        <option value="invalid">{t('Erroneous record')}</option>
        <option value="test">{t('Test record')}</option>
      </select>
    </label>
    <label className="measure-date"><span>{t('Reason')}</span>
      <input className="input" value={reason} maxLength={500} onChange={e => setReason(e.target.value)} />
    </label>
    <Button variant="ghost" disabled={!reason.trim()} onClick={() => {
      let saved = false
      update(state => {
        const current = record === 'workout' ? state.workouts.find(w => w.id === item.id) : state.activities?.[item.id]
        if (current?._ts !== item._ts) return
        saved = classifyEvidence(state, { record, id: item.id, classification, reason }, { actor: 'owner', now: Date.now() })
      })
      if (saved) close()
      else toast(t('The activity changed. Review the reports again.'))
    }}>{t('Confirm exclusion')}</Button>
    </details>
  </>
}
