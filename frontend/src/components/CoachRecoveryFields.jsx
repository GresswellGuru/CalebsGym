import { t } from '../lib/i18n.js'

export const swellingLabels = { unknown: 'Unknown', less: 'Less', same: 'Same', more: 'More' }

export function CoachRecoveryFields({ value, onChange, children }) {
  return <fieldset style={{ display: 'grid', border: 0, padding: 0, margin: 0, gap: 8 }}>
    <legend>Recovery check-in</legend>
    {children}
    <label className="row between">Pain (0–10)
      <select className="field" style={{ width: '60%' }} aria-label="Pain (0–10)" value={value.pain}
        onChange={e => onChange({ ...value, pain: e.target.value })}>
        <option value="">Unknown</option>
        {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
      </select>
    </label>
    <label className="row between">Swelling
      <select className="field" style={{ width: '60%' }} aria-label="Swelling" value={value.swelling}
        onChange={e => onChange({ ...value, swelling: e.target.value })}>
        {Object.entries(swellingLabels).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
      </select>
    </label>
  </fieldset>
}
