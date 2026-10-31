'use client';

import { WEEKDAYS, type ScheduleRule } from '@/lib/format';
import styles from './ui.module.css';

interface Props {
  rules: ScheduleRule[];
  onChange(rules: ScheduleRule[]): void;
}

// One row per weekly class: day, start time, length.
export function ScheduleEditor({ rules, onChange }: Props) {
  const set = (i: number, patch: Partial<ScheduleRule>) =>
    onChange(rules.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.label}>Weekly schedule</legend>
      {rules.length === 0 && <p className={styles.hint}>No classes yet. Add one below.</p>}
      {rules.map((r, i) => (
        <div key={i} className={styles.scheduleRow}>
          <label className={styles.hint}>
            Day
            <select
              className={styles.input}
              value={r.weekday}
              onChange={(e) => set(i, { weekday: Number(e.target.value) })}
            >
              {WEEKDAYS.map((d, idx) => (
                <option key={d} value={idx}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.hint}>
            Starts
            <input
              className={styles.input}
              type="time"
              value={r.startTime}
              onChange={(e) => set(i, { startTime: e.target.value })}
              required
            />
          </label>
          <label className={styles.hint}>
            Minutes
            <input
              className={styles.input}
              type="number"
              min={15}
              max={600}
              step={5}
              value={r.durationMin}
              onChange={(e) => set(i, { durationMin: Number(e.target.value) })}
              required
            />
          </label>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => onChange(rules.filter((_, idx) => idx !== i))}
            aria-label={`Remove ${WEEKDAYS[r.weekday]} class`}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className={styles.secondary}
        onClick={() => onChange([...rules, { weekday: 1, startTime: '17:00', durationMin: 60 }])}
      >
        Add a class
      </button>
    </fieldset>
  );
}
