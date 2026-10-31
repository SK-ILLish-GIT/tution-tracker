'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatMoney, METHOD_LABEL } from '@/lib/format';

interface Receipt {
  receiptNo: string;
  amount: number;
  method: string;
  reference: string | null;
  receivedOn: string;
  for: string;
  student: { fullName: string; email: string };
  batchName: string;
  institute: { name: string; phone: string | null };
}

// A printable receipt. The surrounding app navigation is hidden when printing.
export default function ReceiptPage() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const { request } = useAuth();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    request<Receipt>(`/payments/${id}/receipt`)
      .then(setReceipt)
      .catch((err) => setError(describeError(err)));
  }, [request, id]);

  return (
    <>
      <p className="no-print">
        <Link href={`/${slug}/student/fees`}>← Fees</Link>
      </p>
      <FormError message={error} />
      {receipt ? (
        <article className={styles.receipt} aria-label={`Receipt ${receipt.receiptNo}`}>
          <h1>{receipt.institute.name}</h1>
          {receipt.institute.phone && <p className={styles.muted}>{receipt.institute.phone}</p>}
          <h2>Payment receipt</h2>
          {(
            [
              ['Receipt no.', receipt.receiptNo],
              ['Received from', receipt.student.fullName],
              ['Batch', receipt.batchName],
              ['For', receipt.for],
              ['Date', formatDate(receipt.receivedOn)],
              ['Paid by', METHOD_LABEL[receipt.method] ?? receipt.method],
              ...(receipt.reference ? [['Reference', receipt.reference]] : []),
            ] as [string, string][]
          ).map(([k, v]) => (
            <div key={k} className={styles.receiptRow}>
              <span className={styles.muted}>{k}</span>
              <span>{v}</span>
            </div>
          ))}
          <div className={styles.receiptRow}>
            <strong>Amount</strong>
            <strong>{formatMoney(receipt.amount)}</strong>
          </div>
          <p className="no-print" style={{ marginTop: '1rem' }}>
            <button className={styles.button} onClick={() => window.print()}>
              Print receipt
            </button>
          </p>
        </article>
      ) : (
        !error && <p role="status">Loading…</p>
      )}
    </>
  );
}
