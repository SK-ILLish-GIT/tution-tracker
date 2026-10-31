'use client';

import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { formatMoney, paiseToRupees, rupeesToPaise } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

interface Row {
  id: string;
  name: string;
  slug: string;
  approvalStatus: string;
  activeStudents: number;
  customPrice: number | null;
  needsPrice: boolean;
  slab: { minStudents: number; maxStudents: number | null } | null;
}

function PriceRow({ row, onSaved }: { row: Row; onSaved(): void }) {
  const request = usePlatformRequest();
  const [value, setValue] = useState(paiseToRupees(row.customPrice));
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const price = value.trim() === '' ? null : rupeesToPaise(value);
    if (price === undefined) return setError('Enter the price in rupees.');
    try {
      await request(`/platform/institutes/${row.id}/subscription`, {
        method: 'PATCH',
        body: { customPriceOverride: price },
      });
      onSaved();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <li className={styles.listItem}>
      <div>
        <strong>{row.name}</strong> <span className={styles.muted}>/{row.slug}</span>{' '}
        {row.needsPrice && <span className={styles.badgeWarn}>Needs a price</span>}
        <div className={styles.hint}>
          {row.activeStudents} enrolled now
          {row.slab ? ` · slab ${row.slab.minStudents}–${row.slab.maxStudents ?? 'no limit'}` : ''}
          {row.customPrice !== null ? ` · custom ${formatMoney(row.customPrice)}` : ''}
        </div>
        <FormError message={error} />
      </div>
      <form className={styles.inlineForm} onSubmit={save}>
        <label className={styles.hint}>
          Custom price (₹/month)
          <input
            className={styles.input}
            type="number"
            min={0}
            step="0.01"
            placeholder="Use the slab price"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            style={{ width: '10rem' }}
          />
        </label>
        <button className={styles.secondary}>Save price</button>
      </form>
    </li>
  );
}

// Negotiated prices, and the teachers whose slab is a custom quote and still has none.
export function PricesTable({ refreshKey }: { refreshKey: number }) {
  const request = usePlatformRequest();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await request<{ institutes: Row[] }>('/platform/institutes?status=approved');
      setRows(res.institutes);
    } catch (err) {
      setError(describeError(err));
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const needing = rows?.filter((r) => r.needsPrice) ?? [];
  const shown = showAll ? (rows ?? []) : needing;

  return (
    <section className={styles.stack} aria-labelledby="prices-heading">
      <div className={styles.row}>
        <h2 id="prices-heading">Teacher prices</h2>
        <label className={styles.checkRow}>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Show every teacher
        </label>
      </div>
      <FormError message={error} />
      {rows === null ? (
        <p role="status">Loading…</p>
      ) : shown.length === 0 ? (
        <p className={styles.muted}>
          {showAll
            ? 'No approved teachers yet.'
            : 'Every teacher has a price. Tick the box to set a custom one.'}
        </p>
      ) : (
        <ul className={styles.list}>
          {shown.map((r) => (
            <PriceRow key={`${r.id}-${r.customPrice}`} row={r} onSaved={() => void load()} />
          ))}
        </ul>
      )}
    </section>
  );
}
