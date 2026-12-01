'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import {
  ApiError,
  api,
  clearToken,
  CurrentUser,
  getToken,
  Role,
  roleLabel,
} from '@/lib/api';

type Department = {
  id: number;
  name: string;
};

type DirectoryUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
  department: Department | null;
};

type Draft = {
  role: Role;
  departmentId: string;
};

const roles: Role[] = ['REPORTER', 'TECHNICIAN', 'ADMIN'];

const fieldClass =
  'h-11 rounded-lg border border-zinc-300 bg-transparent px-3 dark:border-zinc-700';

function draftOf(person: DirectoryUser): Draft {
  return {
    role: person.role,
    departmentId: person.department ? String(person.department.id) : '',
  };
}

function isUnauthorized(caught: unknown) {
  return caught instanceof ApiError && caught.status === 401;
}

export function UsersScreen() {
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [people, setPeople] = useState<DirectoryUser[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function load() {
    const [directory, departmentList] = await Promise.all([
      api<DirectoryUser[]>('/users'),
      api<Department[]>('/departments'),
    ]);
    setPeople(directory);
    setDepartments(departmentList);
    setDrafts(Object.fromEntries(directory.map((person) => [person.id, draftOf(person)])));
  }

  useEffect(() => {
    if (!getToken()) {
      router.replace('/');
      return;
    }

    let ignore = false;
    api<CurrentUser>('/auth/me')
      .then(async (current) => {
        if (ignore) return;
        setUser(current);
        if (current.role !== 'ADMIN') {
          setReady(true);
          return;
        }
        const [directory, departmentList] = await Promise.all([
          api<DirectoryUser[]>('/users'),
          api<Department[]>('/departments'),
        ]);
        if (ignore) return;
        setPeople(directory);
        setDepartments(departmentList);
        setDrafts(
          Object.fromEntries(directory.map((person) => [person.id, draftOf(person)])),
        );
        setReady(true);
      })
      .catch(() => {
        if (ignore) return;
        clearToken();
        router.replace('/');
      });

    return () => {
      ignore = true;
    };
  }, [router]);

  function setRole(id: number, role: Role) {
    setDrafts((current) => ({
      ...current,
      [id]: {
        role,
        departmentId: role === 'TECHNICIAN' ? current[id].departmentId : '',
      },
    }));
  }

  async function saveUser(event: FormEvent<HTMLFormElement>, person: DirectoryUser) {
    event.preventDefault();
    const draft = drafts[person.id];
    if (!draft) return;
    setError(null);
    setPending(true);
    const body =
      draft.role === 'TECHNICIAN'
        ? { role: draft.role, departmentId: Number(draft.departmentId) }
        : { role: draft.role, departmentId: null };
    try {
      await api(`/users/${person.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      await load();
    } catch (caught) {
      if (isUnauthorized(caught)) {
        clearToken();
        router.replace('/');
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Could not save this user');
    } finally {
      setPending(false);
    }
  }

  if (!ready || !user) {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading…</p>;
  }

  const admin = user.role === 'ADMIN';

  return (
    <section className="flex w-full max-w-md flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          <Link href="/" className="font-medium text-foreground">
            Back
          </Link>
        </p>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {admin ? (
        <ul className="flex flex-col gap-6">
          {people.map((person) => {
            const draft = drafts[person.id] ?? draftOf(person);
            return (
              <li key={person.id}>
                <form
                  onSubmit={(event) => saveUser(event, person)}
                  className="flex flex-col gap-3"
                >
                  <div>
                    <p className="font-medium">{person.name}</p>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      {person.email}
                    </p>
                  </div>
                  <label className="flex flex-col gap-1 text-sm">
                    Role
                    <select
                      aria-label={`Role for ${person.name}`}
                      value={draft.role}
                      onChange={(event) => setRole(person.id, event.target.value as Role)}
                      className={fieldClass}
                    >
                      {roles.map((role) => (
                        <option key={role} value={role}>
                          {roleLabel(role)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {draft.role === 'TECHNICIAN' ? (
                    <label className="flex flex-col gap-1 text-sm">
                      Department
                      <select
                        required
                        aria-label={`Department for ${person.name}`}
                        value={draft.departmentId}
                        onChange={(event) =>
                          setDrafts((current) => ({
                            ...current,
                            [person.id]: {
                              role: 'TECHNICIAN',
                              departmentId: event.target.value,
                            },
                          }))
                        }
                        className={fieldClass}
                      >
                        <option value="">Choose a department</option>
                        {departments.map((department) => (
                          <option key={department.id} value={department.id}>
                            {department.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <button
                    type="submit"
                    disabled={pending}
                    className="h-11 rounded-full border border-zinc-300 px-4 font-medium dark:border-zinc-700 disabled:opacity-60"
                  >
                    Save {person.name}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Only an admin can change a user&apos;s role.
        </p>
      )}
    </section>
  );
}
