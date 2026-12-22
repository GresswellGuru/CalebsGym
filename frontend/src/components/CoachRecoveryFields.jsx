import { t } from '../lib/i18n.js'

export const swellingLabels = { unknown: 'Unknown', less: 'Less', same: 'Same', more: 'More' }

export function CoachRecoveryFields({ value, onChange, children }) {
  return <div className="recovery-fields" role="group" aria-label="Recovery check-in">
    {children}
    <label >Pain (0–10)
      <select className="field" aria-label="Pain (0–10)" value={value.pain}
        onChange={e => onChange({ ...value, pain: e.target.value })}>
        <option value="">Unknown</option>
        {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
      </select>
    </label>
    <label >Swelling
      <select className="field" aria-label="Swelling" value={value.swelling}
        onChange={e => onChange({ ...value, swelling: e.target.value })}>
        {Object.entries(swellingLabels).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
      </select>
    </label>
  </div>
}
