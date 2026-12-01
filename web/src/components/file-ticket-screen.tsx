'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, Textarea, TextInput } from '@/components/ui/fields';
import { api, ApiError, clearToken, CurrentUser, getToken } from '@/lib/api';

type Department = {
  id: number;
  name: string;
};

type Ticket = {
  id: number;
};

export function FileTicketScreen() {
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [ready, setReady] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace('/');
      return;
    }

    let ignore = false;
    Promise.all([api<CurrentUser>('/auth/me'), api<Department[]>('/departments')])
      .then(([current, list]) => {
        if (ignore) return;
        setUser(current);
        setDepartments(list);
        setReady(true);
      })
      .catch((caught) => {
        if (ignore) return;
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setError(caught instanceof Error ? caught.message : 'Could not load the form');
        setReady(true);
      });

    return () => {
      ignore = true;
    };
  }, [router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const created = await api<Ticket>('/tickets', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          location,
          departmentId: Number(departmentId),
        }),
      });
      router.push(`/tickets/${created.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not file the ticket');
      setPending(false);
    }
  }

  if (!ready) {
    return <p className="text-sm text-muted">Loading…</p>;
  }

  if (!user) {
    return (
      <section className="flex w-full max-w-md flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">File a ticket</h1>
        <p className="text-sm text-danger">{error ?? 'Could not load the form'}</p>
        <Link href="/" className="text-sm font-medium">
          Back
        </Link>
      </section>
    );
  }

  if (user.role !== 'REPORTER') {
    return (
      <section className="flex w-full max-w-md flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">File a ticket</h1>
        <p>Only a reporter can file a ticket.</p>
        <Link href="/" className="text-sm font-medium">
          Back
        </Link>
      </section>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full max-w-md flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">File a ticket</h1>
        <p className="mt-1 text-sm text-muted">
          <Link href="/" className="font-medium text-foreground">
            Back
          </Link>
        </p>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Title
        <TextInput required value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Description
        <Textarea
          required
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Location
        <TextInput
          required
          value={location}
          onChange={(event) => setLocation(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Department
        <Select
          required
          value={departmentId}
          onChange={(event) => setDepartmentId(event.target.value)}
        >
          <option value="">Choose a department</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </Select>
      </label>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? 'Filing…' : 'File ticket'}
      </Button>
    </form>
  );
}
