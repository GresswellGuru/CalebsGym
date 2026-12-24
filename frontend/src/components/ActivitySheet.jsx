import EvidenceClassification from './EvidenceClassification.jsx'
import { useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtDate, fmtNum, todayISO, uid } from '../lib/format.ts'
import { NOTE_MAX } from '../lib/history.ts'
import { tappable, useSheetKeyboard } from '../lib/use-sheet-keyboard.js'
import { SPORTS, SPORT_LABEL, SPORT_ICON, SPORT_PRESETS, ACTIVITY_MIN_MAX, activitiesOf, withActivity, activityName, readActivity, captureManualActivity, captureActivityRange, activityRangeValue, correctActivity, activityGroups, activityMatchCandidates, linkActivityReports } from '../lib/activities.js'
import DateField from './DateField.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'

// Activities (lib/activities.js): a run, a ride, a padel match. Most arrive by themselves from
// Apple Health or Health Connect, or from an import; this sheet logs one by hand (web, no watch)
// and opens an existing one to fix or remove. Opened from History and a day in the calendar.

const SOURCE_LINE = {
  manual: 'Manual',
  hc: 'From Health Connect',
  ah: 'From Apple Health',
  import: 'From an import',
  or: 'From openRunning',
}

// Distances in the profile's unit: km, or miles next to lb.
const MI = 1.609344
const EFFORT_LABEL = { easy: 'Light effort', moderate: 'Moderate effort', hard: 'Hard effort' }
function localTime(at) {
  if (!at) return ''
  const date = new Date(at)
  return [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, '0')).join(':')
}
export const distText = (S, km) => (S?.unit === 'lb' ? t('{0} mi', fmtNum(Math.round(km / MI * 10) / 10)) : t('{0} km', fmtNum(Math.round(km * 10) / 10)))

function ActivityLog({ id = null, day = null, initialSport = '', close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const had = id ? activitiesOf(S).find(a => a.id === id) : null
  const original = id ? readActivity(S.activities?.[id]) : null
  const [sport, setSport] = useState(had?.sport || initialSport)
  const [min, setMin] = useState(original?.min == null ? '' : String(original.min))
  const [d, setD] = useState(had?.d || day || todayISO())
  const [time, setTime] = useState(localTime(original?.at))
  const [effort, setEffort] = useState(original?.effort || '')
  const [note, setNote] = useState(original?.note || '')
  const [dateMode, setDateMode] = useState('date')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [count, setCount] = useState('1')
  const [requestId] = useState(uid)
  const [sourceStamp] = useState(() => S.activities?.[id]?._ts)
  const noteRef = useRef(null)
  const onNoteFocus = useSheetKeyboard(noteRef)
  const duration = min === '' ? null : Number(min)
  const valid = sport && d && d <= todayISO() && (duration === null ? !had || had.src === 'manual'
    : Number.isInteger(duration) && duration >= 1 && duration <= ACTIVITY_MIN_MAX)
  const sameTime = original && d === original.d && time === localTime(original.at)
  const at = sameTime ? original.at : time ? new Date(d + 'T' + time).getTime() : undefined
  const timeValid = !time || (Number.isFinite(at) && at <= Date.now())
  const range = dateMode !== 'date'
  const report = range ? { sport, count: Number(count), note, ...(dateMode === 'range' ? { from, to } : {}) } : null
  const rangeValid = range && !!activityRangeValue(report, Date.now())
  const save = () => {
    if (range) {
      if (!rangeValid) return
      let saved = false
      update(s => { saved = captureActivityRange(s, { id: requestId, at: Date.now(), report }) })
      if (saved) close()
      return
    }
    if (!valid || !timeValid) return
    const activity = {
      ...original, d, sport, min: duration, at, effort, note: note.trim().slice(0, NOTE_MAX),
      end: sameTime && duration === original.min ? original.end : undefined,
    }
    let saved = false
    update(s => {
      if (id) {
        if (s.activities?.[id]?._ts !== sourceStamp) return
        const corrected = correctActivity(s.activities, id, activity, { actor: 'owner', now: Date.now() })
        if (corrected) { s.activities = corrected; saved = true }
      } else saved = captureManualActivity(s, { id: requestId, at: Date.now(), activity })
    })
    if (saved) close()
    toast(saved ? had ? t('Saved') : t('{0} logged. Your legs have opinions.', t(SPORT_LABEL[sport])) : t('The activity changed. Review the reports again.'))
  }
  const candidates = had?.provenance ? [] : activityMatchCandidates(activityGroups(S.activities), had)
  const link = (otherId, same = true) => {
    let saved = false
    update(s => {
      if (s.activities?.[id]?._ts !== sourceStamp) return
      const activities = linkActivityReports(s.activities, id, otherId, Date.now(), same)
      if (activities) { s.activities = activities; saved = true }
    })
    if (saved) close()
    toast(saved ? t(same ? 'Activity reports linked' : 'Saved') : t('The activity changed. Review the reports again.'))
  }
  const remove = () => {
    let removed = false
    update(s => {
      if (s.activities?.[id]?._ts !== sourceStamp) return
      s.activities = withActivity(s.activities, id, null)
      removed = true
    })
    if (removed) close()
    toast(t(removed ? 'Activity removed' : 'The activity changed. Review the reports again.'))
  }
  return <>
    <h3>{had ? t('Edit activity') : t('Log an activity')}</h3>
    {had && <div className="muted small" style={{ marginBottom: 12 }}>
      {[...new Set((had.provenance || [had]).map(report => SOURCE_LINE[report.src]).filter(Boolean))]
        .map(label => t(label)).join(' · ')}
    </div>}
    {had?.matchConflict && <p className="muted small">{t('Training credit held pending match review')}</p>}
    {had && <EvidenceClassification record="activity" item={had} close={close} />}
    {candidates.length > 0 && <details>
      <summary>{t('Possible matching activity')}</summary>
      <p className="muted small">{t('Training credit held pending match review')}</p>
      {candidates.map(candidate => <div key={candidate.id}><Button variant="ghost" onClick={() => link(candidate.id)}>
        {t('Same session')} · {t(SOURCE_LINE[candidate.src] || 'Imported activity')}{candidate.origin ? ' · ' + candidate.origin : ''}
        {candidate.at ? ' · ' + localTime(candidate.at) : ''}{candidate.min == null ? '' : ' · ' + t('{0} min', candidate.min)}
      </Button><Button variant="ghost" onClick={() => link(candidate.id, false)}>{t('Different session')}</Button></div>)}
    </details>}
    <div className="chips rec-kinds" role="radiogroup" aria-label={t('Sport')} style={{ margin: '0 0 12px', flexWrap: 'wrap' }}>
      {SPORTS.map(k => <button key={k} type="button" role="radio" aria-checked={sport === k}
        className={'chip nocap ichip' + (sport === k ? ' on' : '')} onClick={() => setSport(k)}>
        <Icon name={SPORT_ICON[k]} />{t(SPORT_LABEL[k])}</button>)}
    </div>
    {!had && <div className="chips" role="radiogroup" aria-label={t('Date')} style={{ marginBottom: 12 }}>
      {[['date', 'Date'], ['range', 'Date range'], ['unknown', 'Unknown date']].map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={dateMode === value} className={'chip' + (dateMode === value ? ' on' : '')} onClick={() => setDateMode(value)}>{t(label)}</button>)}
    </div>}
    {range ? <>
      {dateMode === 'range' && <>
        <label className="measure-date"><span>{t('From')}</span><DateField value={from} max={to || todayISO()} onChange={setFrom} label={t('From')} /></label>
        <label className="measure-date"><span>{t('To')}</span><DateField value={to} min={from} max={todayISO()} onChange={setTo} label={t('To')} /></label>
      </>}
      <label className="measure-date"><span>{t('Sessions')}</span><input className="input" type="number" inputMode="numeric" min="1" max="50" step="1" value={count} onChange={e => setCount(e.target.value)} /></label>
      <textarea ref={noteRef} className="input" rows={2} maxLength={NOTE_MAX} value={note} placeholder={t('How was it? (optional)')} onFocus={onNoteFocus} onChange={e => setNote(e.target.value)} />
    </> : <>
    <label className="measure-date">
      <span>{t('Minutes')}</span>
      <input className="input" type="number" inputMode="numeric" min="1" max={ACTIVITY_MIN_MAX} step="1"
        value={min} onChange={e => setMin(e.target.value)} />
    </label>
    <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      {SPORT_PRESETS.map(m => <button key={m} type="button" className={'chip nocap' + (duration === m ? ' on' : '')}
        aria-pressed={duration === m} onClick={() => setMin(duration === m ? '' : String(m))}>{t('{0} min', m)}</button>)}
    </div>
    <details className="small">
      <summary>{t('Activity details (optional)')}</summary>
      <label className="measure-date">
        <span>{t('Date')}</span>
        <DateField value={d} max={todayISO()} onChange={setD} label={t('Date')} />
      </label>
      <label className="measure-date">
        <span>{t('Activity start time')}</span>
        <input className="input" type="time" value={time} onChange={e => setTime(e.target.value)} />
      </label>
      <label className="measure-date">
        <span>{t('Activity effort')}</span>
        <select className="input" value={effort} onChange={e => setEffort(e.target.value)}>
          <option value="">—</option>
          {Object.entries(EFFORT_LABEL).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
        </select>
      </label>
      <textarea ref={noteRef} className="input" rows={2} maxLength={NOTE_MAX} value={note}
        placeholder={t('How was it? (optional)')} onFocus={onNoteFocus} onChange={e => setNote(e.target.value)} />
    </details>
    </>}
    <div style={{ height: 16 }} />
    <Button variant="primary" icon="check" onClick={save} disabled={range ? !rangeValid : !valid || !timeValid}>{t('Save')}</Button>
    {had && <><div style={{ height: 8 }} /><Button variant="ghost" icon="trash" onClick={remove}>{t('Remove')}</Button></>}
  </>
}

/** Log a new activity (on `day`, else today), or open the one with `id`. */
export const activitySheet = ({ id = null, day = null, initialSport = '' } = {}) =>
  useUI.getState().openSheet(close => <ActivityLog id={id} day={day} initialSport={initialSport} close={close} />)

/** One activity as a list row, the way History lists a workout. */
export function ActivityRow({ a, showDate = true }) {
  const S = useStore(s => s.S)
  return <div className="item act-row" data-activity={a.id} {...tappable(() => activitySheet({ id: a.id }))}>
    <span className="lrow-i act-i" aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 8, fontSize: 19 }}><Icon name={SPORT_ICON[a.sport] || 'flag'} /></span>
    <div className="grow"><div className="tt">{activityName(a, t)}</div>
      <div className="ss">{[showDate ? fmtDate(a.d, true) : null, a.min == null ? null : t('{0} min', a.min), EFFORT_LABEL[a.effort] ? t(EFFORT_LABEL[a.effort]) : null, a.km ? distText(S, a.km) : null, a.note].filter(Boolean).join(' · ')}</div></div>
    <Icon name="chevronRight" className="chev" />
  </div>
}
