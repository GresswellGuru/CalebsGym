import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { Button } from './ui.jsx'
import { isSideSet } from '../lib/workout-model.ts'
import { measurementFields, validMeasurement } from '../lib/fitness-coach/measurements.js'

function openObservation(row, field, label, save) {
  let input
  const qualitative = field === 'movementQuality'
  useUI.getState().openSheet(close => <>
    <h3>{label}</h3>
    {qualitative
      ? <textarea className="input" ref={el => { input = el }} maxLength={500} aria-label={label} defaultValue={row[field] ?? ''} />
      : <input className="field" ref={el => { input = el }} type="number" min="0" step="any"
          aria-label={label} defaultValue={row[field] ?? ''} />}
    <Button onClick={() => {
      const value = qualitative ? input.value.trim() || null : input.value === '' ? null : input.valueAsNumber
      if (!qualitative && value !== null && !validMeasurement(field, value)) {
        useUI.getState().toast(t('Enter a valid measurement.'))
        return
      }
      if (save(value) === false) useUI.getState().toast(t('“{0}” changed on another device meanwhile, so it stays as it is.', label))
      close()
    }}>{t('Save')}</Button>
  </>)
}

export function observationItems(set, target, save, configuredOnly = false) {
  return (isSideSet(set) ? ['L', 'R'] : [null]).flatMap(side => {
    const row = side ? set.sides[side] : set
    return [...measurementFields, 'movementQuality'].filter(field =>
      !configuredOnly || target?.measurement === field || row[field] != null).map(field => {
      const name = field === 'jumpHeightCm' ? t('Jump height (cm)')
        : field === 'rangeOfMotionDeg' ? t('Range of motion (°)') : t('Movement quality')
      const label = side ? name + ' · ' + t(side === 'L' ? 'Left' : 'Right') : name
      return { icon: field === 'movementQuality' ? 'note' : 'ruler', label, sub: row[field]?.toString(),
        onClick: () => openObservation(row, field, label, value => save(side, field, value)) }
    })
  })
}
