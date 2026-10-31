'use client';

import { useRef, useState } from 'react';
import styles from './ui.module.css';

interface Props {
  name: string;
  status: 'present' | 'absent' | null;
  awaitingApproval: boolean;
  disabled: boolean;
  onMark(status: 'present' | 'absent'): void;
}

const THRESHOLD = 70;

// One student in the attendance list. Swipe right for Present, left for Absent; the buttons do the
// same for anyone who is not swiping (keyboard, screen reader, mouse).
export function SwipeRow({ name, status, awaitingApproval, disabled, onMark }: Props) {
  const [dx, setDx] = useState(0);
  const startX = useRef<number | null>(null);

  function onPointerDown(e: React.PointerEvent<HTMLLIElement>) {
    if (disabled || (e.target as HTMLElement).closest('button')) return;
    startX.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLLIElement>) {
    if (startX.current === null) return;
    setDx(Math.max(-120, Math.min(120, e.clientX - startX.current)));
  }

  function finish() {
    if (startX.current === null) return;
    if (dx >= THRESHOLD) onMark('present');
    else if (dx <= -THRESHOLD) onMark('absent');
    startX.current = null;
    setDx(0);
  }

  const tint = dx > 10 ? styles.swipePresent : dx < -10 ? styles.swipeAbsent : '';

  return (
    <li
      className={`${styles.swipeRow} ${tint}`}
      style={{ transform: `translateX(${dx}px)` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <div>
        <strong>{name}</strong>{' '}
        {status === null ? (
          <span className={styles.badge}>Not marked</span>
        ) : (
          <span className={styles.badge}>
            {status === 'present' ? 'Present' : 'Absent'}
            {awaitingApproval ? ' · checked in, awaiting approval' : ''}
          </span>
        )}
      </div>
      <div className={styles.inlineForm}>
        <button
          className={status === 'present' ? styles.button : styles.secondary}
          disabled={disabled}
          aria-pressed={status === 'present'}
          aria-label={`Mark ${name} present`}
          onClick={() => onMark('present')}
        >
          P
        </button>
        <button
          className={status === 'absent' ? styles.button : styles.secondary}
          disabled={disabled}
          aria-pressed={status === 'absent'}
          aria-label={`Mark ${name} absent`}
          onClick={() => onMark('absent')}
        >
          A
        </button>
      </div>
    </li>
  );
}
