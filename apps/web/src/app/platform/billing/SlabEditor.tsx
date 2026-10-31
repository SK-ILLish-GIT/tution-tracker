'use client';

import { useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { paiseToRupees, rupeesToPaise } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

interface ApiSlab {
  minStudents: number;
  maxStudents: number | null;
  monthlyPrice: number | null;
}

// Rows are edited as text and checked by the server, which owns the rules (no gaps, no overlaps).
interface Row {
  min: string;
  max: string;
  price: string;
}

const toRow = (s: ApiSlab): Row => ({
  min: String(s.minStudents),
  max: s.maxStudents === null ? '' : String(s.maxStudents),
  price: paiseToRupees(s.monthlyPrice),
});

export function SlabEditor({ onSaved }: { onSaved(): void }) {
  const request = usePlatformRequest();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    request<{ slabs: ApiSlab[] }>('/platform/slabs')
      .then((r) => setRows(r.slabs.map(toRow)))
      .catch((err) => setError(describeError(err)));
  }, [request]);

  const set = (i: number, patch: Partial<Row>) =>
    setRows((list) => list!.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const slabs = rows!.map((r) => ({
        minStudents: Number(r.min),
        maxStudents: r.max.trim() === '' ? null : Number(r.max),
        monthlyPrice: r.price.trim() === '' ? null : (rupeesToPaise(r.price) ?? NaN),
      }));
      if (
        slabs.some((s) => Number.isNaN(s.minStudents) || Number.isNaN(s.monthlyPrice as number))
      ) {
        throw new Error('Check the numbers: use whole students and a price in rupees.');
      }
      const res = await request<{ slabs: ApiSlab[] }>('/platform/slabs', {
        method: 'PUT',
        body: { slabs },
      });
      setRows(res.slabs.map(toRow));
      setNotice('Slabs saved. Invoices already issued keep the price they were billed at.');
      onSaved();
    } catch (err) {
      setError(err instanceof Error && !('status' in err) ? err.message : describeError(err));
    }
  }

  return (
    <section className={styles.stack} aria-labelledby="slabs-heading">
      <h2 id="slabs-heading">Price slabs</h2>
      <p className={styles.muted}>
        A teacher pays the price of the slab their peak student count falls in. Leave a price empty
        for a custom quote.
      </p>
      <FormError message={error} />
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}
      {rows === null ? (
        <p role="status">Loading…</p>
      ) : (
        <form className={styles.form} onSubmit={save}>
          {rows.map((r, i) => (
            <div key={i} className={styles.scheduleRow}>
              <label className={styles.hint}>
                From (students)
                <input
                  className={styles.input}
                  type="number"
                  min={1}
                  required
                  value={r.min}
                  onChange={(e) => set(i, { min: e.target.value })}
                />
              </label>
              <label className={styles.hint}>
                To (empty = no limit)
                <input
                  className={styles.input}
                  type="number"
                  min={1}
                  value={r.max}
                  onChange={(e) => set(i, { max: e.target.value })}
                />
              </label>
              <label className={styles.hint}>
                Price per month (₹)
                <input
                  className={styles.input}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Custom quote"
                  value={r.price}
                  onChange={(e) => set(i, { price: e.target.value })}
                />
              </label>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setRows((list) => list!.filter((_, idx) => idx !== i))}
                aria-label={`Remove slab ${i + 1}`}
              >
                Remove
              </button>
            </div>
          ))}
          <div className={styles.inlineForm}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => setRows((list) => [...list!, { min: '', max: '', price: '' }])}
            >
              Add a slab
            </button>
            <button className={styles.button}>Save slabs</button>
          </div>
        </form>
      )}
    </section>
  );
}
