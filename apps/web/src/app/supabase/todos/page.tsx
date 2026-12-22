import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { supabaseKey, supabaseUrl } from '@/utils/supabase/config';
import { createClient } from '@/utils/supabase/server';

// Development-only example. Supabase row-level security determines which rows are visible.
export default async function TodosPage() {
  if (process.env.NODE_ENV !== 'development' || !supabaseUrl || !supabaseKey) notFound();

  const supabase = createClient(await cookies());
  const { data: todos, error } = await supabase.from('todos').select('id, name');

  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-3xl">Supabase todos</h1>
      <Card className="p-5">
        {error ? (
          <p role="alert">Could not load todos. Check the project, table and read permissions.</p>
        ) : todos.length === 0 ? (
          <p>No todos visible to this session.</p>
        ) : (
          <ul className="divide-y">
            {todos.map((todo) => (
              <li key={todo.id} className="py-2">
                {todo.name}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
