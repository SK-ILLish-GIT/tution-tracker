'use client';

import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Pill, type TuitionRow } from '@/components/platform/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { describeError } from '@/lib/api';
import { paiseToRupees, rupeesToPaise } from '@/lib/format';
import { usePlatformRequest } from '@/lib/platform';

interface ApiSlab {
  name: string;
  label: string;
  maxTeachers: number | null;
  minStudents: number;
  maxStudents: number | null;
  monthlyPrice: number | null;
}

// Edited as text and checked by the server, which owns the rules (no gaps, no overlaps).
interface Option {
  label: string; // "Basic", "Pro", "Max"
  max: string; // "up to this many students"; empty on the last option means no limit
  price: string;
}
interface Plan {
  name: string;
  teachers: string; // empty means no limit
  options: Option[];
}

function toPlans(slabs: ApiSlab[]): Plan[] {
  const byName = new Map<string, ApiSlab[]>();
  for (const s of slabs) byName.set(s.name, [...(byName.get(s.name) ?? []), s]);
  return [...byName.entries()]
    .map(([name, list]) => {
      const sorted = [...list].sort((a, b) => a.minStudents - b.minStudents);
      return {
        name,
        teachers: sorted[0]!.maxTeachers === null ? '' : String(sorted[0]!.maxTeachers),
        options: sorted.map((o) => ({
          label: o.label,
          max: o.maxStudents === null ? '' : String(o.maxStudents),
          price: paiseToRupees(o.monthlyPrice),
        })),
      };
    })
    .sort(
      (a, b) =>
        Number(a.teachers || 9999) - Number(b.teachers || 9999) || a.name.localeCompare(b.name),
    );
}

/** Each option starts where the one before it ended, so only the upper limit is typed. */
function toSlabs(plans: Plan[]) {
  return plans.flatMap((p) => {
    let min = 1;
    return p.options.map((o) => {
      const max = o.max.trim() === '' ? null : Number(o.max);
      const row = {
        name: p.name.trim(),
        label: o.label.trim(),
        maxTeachers: p.teachers.trim() === '' ? null : Number(p.teachers),
        minStudents: min,
        maxStudents: max,
        monthlyPrice: rupeesToPaise(o.price),
      };
      if (max !== null) min = max + 1;
      return row;
    });
  });
}

// The plans a tuition can be on, and the tuitions too big for any of them.
export function SlabsTab({ refreshKey, onSaved }: { refreshKey: number; onSaved(): void }) {
  const request = usePlatformRequest();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [needing, setNeeding] = useState<TuitionRow[]>([]);

  useEffect(() => {
    request<{ slabs: ApiSlab[] }>('/platform/slabs')
      .then((r) => setPlans(toPlans(r.slabs)))
      .catch((err) => toast.error(describeError(err)));
    request<{ institutes: TuitionRow[] }>('/platform/institutes?status=approved')
      .then((r) => setNeeding(r.institutes.filter((i) => i.needsPrice)))
      .catch(() => undefined);
  }, [request, refreshKey]);

  const patchPlan = (i: number, patch: Partial<Plan>) =>
    setPlans((list) => list!.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  const patchOption = (i: number, j: number, patch: Partial<Option>) =>
    setPlans((list) =>
      list!.map((p, idx) =>
        idx === i
          ? { ...p, options: p.options.map((o, k) => (k === j ? { ...o, ...patch } : o)) }
          : p,
      ),
    );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      const slabs = toSlabs(plans!);
      if (
        slabs.some(
          (s) =>
            !s.name ||
            Number.isNaN(s.maxStudents as number) ||
            Number.isNaN(s.maxTeachers as number) ||
            s.monthlyPrice === undefined,
        )
      ) {
        throw new Error(
          'Check each plan: a name, whole numbers for teachers and students, and a price in rupees.',
        );
      }
      const res = await request<{ slabs: ApiSlab[] }>('/platform/slabs', {
        method: 'PUT',
        body: { slabs },
      });
      setPlans(toPlans(res.slabs));
      toast.success('Plans saved. Bills already sent keep their price.');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error && !('status' in err) ? err.message : describeError(err));
    }
  }

  return (
    <div className="space-y-4">
      {needing.length > 0 && (
        <Card className="p-4">
          <h2 className="font-medium">Custom tuitions waiting for a price</h2>
          <p className="text-sm text-muted-foreground">
            These fit none of the plans below. Open one and set its price in Settings.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {needing.map((n) => (
              <Link key={n.id} href={`/platform/tuitions/${n.id}`}>
                <Pill tone="warn">{n.name}</Pill>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <p className="text-sm text-muted-foreground">
        Each option is a plan a tuition can choose, such as Solo Basic or Team Pro. A tuition that
        has not chosen one is billed on the cheapest option that fits. Anything bigger than every
        option is custom: set its price on the tuition’s page.
      </p>

      {plans && (
        <form onSubmit={save} className="space-y-4">
          {plans.map((p, i) => (
            <Card key={i} className="space-y-3 p-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor={`pn-${i}`} className="text-xs">
                    Plan family
                  </Label>
                  <Input
                    id={`pn-${i}`}
                    value={p.name}
                    onChange={(e) => patchPlan(i, { name: e.target.value })}
                    className="w-36"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`pt-${i}`} className="text-xs">
                    Teachers up to
                  </Label>
                  <Input
                    id={`pt-${i}`}
                    type="number"
                    min={1}
                    placeholder="No limit"
                    value={p.teachers}
                    onChange={(e) => patchPlan(i, { teachers: e.target.value })}
                    className="w-28"
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  aria-label={`Remove plan ${p.name || i + 1}`}
                  onClick={() => setPlans((list) => list!.filter((_, idx) => idx !== i))}
                >
                  <Trash2 className="h-4 w-4" /> Remove plan
                </Button>
              </div>

              <div className="space-y-2">
                {p.options.map((o, j) => (
                  <div key={j} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`ol-${i}-${j}`} className="text-xs">
                        Name
                      </Label>
                      <Input
                        id={`ol-${i}-${j}`}
                        placeholder="Basic"
                        value={o.label}
                        onChange={(e) => patchOption(i, j, { label: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`om-${i}-${j}`} className="text-xs">
                        Students up to
                      </Label>
                      <Input
                        id={`om-${i}-${j}`}
                        type="number"
                        min={1}
                        placeholder="No limit"
                        value={o.max}
                        onChange={(e) => patchOption(i, j, { max: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`op-${i}-${j}`} className="text-xs">
                        ₹ a month
                      </Label>
                      <Input
                        id={`op-${i}-${j}`}
                        type="number"
                        min={0}
                        step="0.01"
                        required
                        value={o.price}
                        onChange={(e) => patchOption(i, j, { price: e.target.value })}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove option ${j + 1} of ${p.name || 'plan'}`}
                      disabled={p.options.length === 1}
                      onClick={() => patchPlan(i, { options: p.options.filter((_, k) => k !== j) })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    patchPlan(i, { options: [...p.options, { label: '', max: '', price: '' }] })
                  }
                >
                  <Plus className="h-4 w-4" /> Add an option
                </Button>
              </div>
            </Card>
          ))}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setPlans((list) => [
                  ...list!,
                  { name: '', teachers: '', options: [{ label: '', max: '', price: '' }] },
                ])
              }
            >
              Add a plan
            </Button>
            <Button>Save plans</Button>
          </div>
        </form>
      )}
    </div>
  );
}
