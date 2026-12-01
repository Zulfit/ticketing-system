'use client';

import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { PriorityBadge, StatusBadge } from '@/components/ui/badge';
import { Button, type ButtonVariant } from '@/components/ui/button';
import { Select, Textarea, TextInput } from '@/components/ui/fields';
import { TicketSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import { api, apiBlob, ApiError, clearToken, CurrentUser, getToken } from '@/lib/api';
import { priorities, priorityLabel, statusLabel } from '@/lib/labels';

type Person = {
  id: number;
  name: string;
};

type TicketStatusName =
  | 'OPEN'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'CLOSED'
  | 'REJECTED';

type TicketAction =
  | 'start'
  | 'resolve'
  | 'close'
  | 'reopen'
  | 'reject'
  | 'return'
  | 'reassign'
  | 'move';

type StatusAction = Exclude<TicketAction, 'reassign' | 'move'>;

type Ticket = {
  id: number;
  title: string;
  description: string;
  location: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: TicketStatusName;
  assignee: Person | null;
  department: { id: number; name: string };
  creator: Person;
  createdAt: string;
  updatedAt: string;
  editable: EditableFields;
  nextAction: { action: TicketAction; status: TicketStatusName }[];
  history: {
    id: number;
    fromStatus: Ticket['status'] | null;
    toStatus: Ticket['status'];
    note: string | null;
    createdAt: string;
    changedBy: Person;
  }[];
};

type Technician = {
  id: number;
  name: string;
};

type PublicComment = {
  id: number;
  body: string;
  createdAt: string;
  author: { id: number; name: string };
};

type CommentThread = {
  comments: PublicComment[];
  canComment: boolean;
};

type PublicPhoto = {
  id: number;
  fileName: string;
  createdAt: string;
};

type PhotoList = {
  photos: PublicPhoto[];
  canAdd: boolean;
  canRemove: boolean;
};

type Department = {
  id: number;
  name: string;
};

type EditableFields = {
  title: boolean;
  description: boolean;
  location: boolean;
  department: boolean;
  priority: boolean;
};

const actionLabels: Record<
  StatusAction,
  { label: string; pendingLabel: string; variant: ButtonVariant }
> = {
  start: { label: 'Start work', pendingLabel: 'Starting…', variant: 'primary' },
  resolve: { label: 'Mark resolved', pendingLabel: 'Resolving…', variant: 'primary' },
  close: { label: 'Close', pendingLabel: 'Closing…', variant: 'danger' },
  reopen: { label: 'Reopen', pendingLabel: 'Reopening…', variant: 'secondary' },
  reject: { label: 'Reject', pendingLabel: 'Rejecting…', variant: 'danger' },
  return: { label: 'Return to open', pendingLabel: 'Returning…', variant: 'secondary' },
};

const statusToast: Record<StatusAction, string> = {
  start: 'Started work',
  resolve: 'Marked the ticket resolved',
  close: 'Closed the ticket',
  reopen: 'Reopened the ticket',
  reject: 'Rejected the ticket',
  return: 'Returned the ticket to open',
};

export function TicketScreen({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [assigneeId, setAssigneeId] = useState('');
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [pendingAction, setPendingAction] = useState<TicketAction | null>(null);
  const [thread, setThread] = useState<CommentThread | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [commentBody, setCommentBody] = useState('');
  const [commentFormError, setCommentFormError] = useState<string | null>(null);
  const [commentPending, setCommentPending] = useState(false);
  const [photos, setPhotos] = useState<PhotoList | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoFormError, setPhotoFormError] = useState<string | null>(null);
  const [photoPending, setPhotoPending] = useState(false);
  const photoForm = useRef<HTMLFormElement>(null);
  const [ready, setReady] = useState(false);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [priority, setPriority] = useState<Ticket['priority']>('MEDIUM');
  const [correctError, setCorrectError] = useState<string | null>(null);
  const [correctPending, setCorrectPending] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState<StatusAction | null>(null);
  const [confirmingPhoto, setConfirmingPhoto] = useState<number | null>(null);
  const [moveDepartmentId, setMoveDepartmentId] = useState('');
  const [moveAssigneeId, setMoveAssigneeId] = useState('');
  const [moveTechnicians, setMoveTechnicians] = useState<Technician[]>([]);
  const [moveTechniciansReady, setMoveTechniciansReady] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [movePending, setMovePending] = useState(false);
  const moveRequest = useRef(0);
  const [commentTicketId, setCommentTicketId] = useState(id);
  if (commentTicketId !== id) {
    setCommentTicketId(id);
    setThread(null);
    setCommentError(null);
    setCommentBody('');
    setCommentFormError(null);
    setPhotos(null);
    setPhotoError(null);
    setPhotoFormError(null);
    setCorrectError(null);
    setCorrectPending(false);
    setEditing(false);
    setConfirming(null);
    setMoveDepartmentId('');
    setMoveAssigneeId('');
    setMoveTechnicians([]);
    setMoveTechniciansReady(false);
    setMoveError(null);
    setMovePending(false);
  }

  useEffect(() => {
    if (!getToken()) {
      router.replace('/');
      return;
    }

    let ignore = false;
    Promise.all([api<Ticket>(`/tickets/${id}`), api<CurrentUser>('/auth/me')])
      .then(async ([loaded, current]) => {
        if (ignore) return;
        setTicket(loaded);
        setUser(current);
        setTitle(loaded.title);
        setDescription(loaded.description);
        setLocation(loaded.location);
        setDepartmentId(String(loaded.department.id));
        setPriority(loaded.priority);
        if (
          loaded.editable.department ||
          loaded.nextAction.some((action) => action.action === 'move')
        ) {
          try {
            const list = await api<Department[]>('/departments');
            if (ignore) return;
            setDepartments(list);
          } catch (caught) {
            if (ignore) return;
            if (caught instanceof ApiError && caught.status === 401) {
              clearToken();
              router.replace('/');
              return;
            }
            const message =
              caught instanceof Error ? caught.message : 'Could not load the departments';
            if (loaded.editable.department) setCorrectError(message);
            if (loaded.nextAction.some((action) => action.action === 'move')) {
              setMoveError(message);
            }
          }
        }
        if (
          (current.role === 'ADMIN' && loaded.status === 'OPEN') ||
          loaded.nextAction.some((action) => action.action === 'reassign')
        ) {
          const people = await api<Technician[]>(
            `/users?role=TECHNICIAN&departmentId=${loaded.department.id}`,
          );
          if (ignore) return;
          setTechnicians(people);
        }
        try {
          const loadedThread = await api<CommentThread>(`/tickets/${id}/comments`);
          if (ignore) return;
          setThread(loadedThread);
        } catch (caught) {
          if (ignore) return;
          if (caught instanceof ApiError && caught.status === 401) {
            clearToken();
            router.replace('/');
            return;
          }
          setCommentError(
            caught instanceof Error ? caught.message : 'Could not load the comments',
          );
        }
        try {
          const loadedPhotos = await api<PhotoList>(`/tickets/${id}/photos`);
          if (ignore) return;
          setPhotos(loadedPhotos);
        } catch (caught) {
          if (ignore) return;
          if (caught instanceof ApiError && caught.status === 401) {
            clearToken();
            router.replace('/');
            return;
          }
          setPhotoError(
            caught instanceof Error ? caught.message : 'Could not load the photos',
          );
        }
        setReady(true);
      })
      .catch((caught) => {
        if (ignore) return;
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        if (caught instanceof ApiError && caught.status === 404) {
          setHidden(true);
          setReady(true);
          return;
        }
        setError(caught instanceof Error ? caught.message : 'Could not load the ticket');
        setReady(true);
      });

    return () => {
      ignore = true;
    };
  }, [id, router]);

  useEffect(() => {
    return () => {
      moveRequest.current += 1;
    };
  }, [id]);

  async function onAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ticket) return;
    setAssignError(null);
    setPending(true);
    try {
      const updated = await api<Ticket>(`/tickets/${ticket.id}/assign`, {
        method: 'PATCH',
        body: JSON.stringify({ assigneeId: Number(assigneeId) }),
      });
      setTicket(updated);
      toast(
        ticket.nextAction.some((item) => item.action === 'reassign')
          ? 'Gave the ticket to another technician'
          : 'Assigned the ticket',
      );
      setAssigneeId('');
      try {
        const loadedThread = await api<CommentThread>(`/tickets/${ticket.id}/comments`);
        setThread(loadedThread);
        setCommentError(null);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setCommentError(
          caught instanceof Error ? caught.message : 'Could not load the comments',
        );
      }
      try {
        const loadedPhotos = await api<PhotoList>(`/tickets/${ticket.id}/photos`);
        setPhotos(loadedPhotos);
        setPhotoError(null);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setPhotoError(
          caught instanceof Error ? caught.message : 'Could not load the photos',
        );
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearToken();
        router.replace('/');
        return;
      }
      setAssignError(caught instanceof Error ? caught.message : 'Could not assign the ticket');
    } finally {
      setPending(false);
    }
  }

  async function onMoveDepartment(value: string) {
    setMoveDepartmentId(value);
    setMoveAssigneeId('');
    setMoveTechnicians([]);
    setMoveTechniciansReady(false);
    setMoveError(null);
    if (!value) return;
    const requestId = ++moveRequest.current;
    try {
      const people = await api<Technician[]>(
        `/users?role=TECHNICIAN&departmentId=${value}`,
      );
      if (moveRequest.current !== requestId) return;
      setMoveTechnicians(people);
      setMoveTechniciansReady(true);
    } catch (caught) {
      if (moveRequest.current !== requestId) return;
      if (caught instanceof ApiError && caught.status === 401) {
        clearToken();
        router.replace('/');
        return;
      }
      setMoveError(
        caught instanceof Error ? caught.message : 'Could not load the technicians',
      );
      setMoveTechniciansReady(true);
    }
  }

  async function onMove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ticket) return;
    setMoveError(null);
    setMovePending(true);
    try {
      const updated = await api<Ticket>(`/tickets/${ticket.id}/move`, {
        method: 'PATCH',
        body: JSON.stringify({
          departmentId: Number(moveDepartmentId),
          assigneeId: Number(moveAssigneeId),
        }),
      });
      moveRequest.current += 1;
      setTicket(updated);
      toast('Moved the ticket');
      setMoveDepartmentId('');
      setMoveAssigneeId('');
      setMoveTechnicians([]);
      setMoveTechniciansReady(false);
      try {
        const loadedThread = await api<CommentThread>(`/tickets/${ticket.id}/comments`);
        setThread(loadedThread);
        setCommentError(null);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setCommentError(
          caught instanceof Error ? caught.message : 'Could not load the comments',
        );
      }
      try {
        const loadedPhotos = await api<PhotoList>(`/tickets/${ticket.id}/photos`);
        setPhotos(loadedPhotos);
        setPhotoError(null);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setPhotoError(
          caught instanceof Error ? caught.message : 'Could not load the photos',
        );
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearToken();
        router.replace('/');
        return;
      }
      setMoveError(caught instanceof Error ? caught.message : 'Could not move the ticket');
    } finally {
      setMovePending(false);
    }
  }

  async function onStatus(action: { action: StatusAction; status: TicketStatusName }) {
    if (!ticket) return;
    setStatusError(null);
    setPendingAction(action.action);
    try {
      const trimmed = note.trim();
      const updated = await api<Ticket>(`/tickets/${ticket.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: action.status,
          ...(trimmed ? { note: trimmed } : {}),
        }),
      });
      setTicket(updated);
      toast(statusToast[action.action]);
      setNote('');
      if (updated.editable.department && departments.length === 0) {
        try {
          const list = await api<Department[]>('/departments');
          setDepartments(list);
        } catch (caught) {
          if (caught instanceof ApiError && caught.status === 401) {
            clearToken();
            router.replace('/');
            return;
          }
          setCorrectError(
            caught instanceof Error ? caught.message : 'Could not load the departments',
          );
        }
      }
      if (user?.role === 'ADMIN' && updated.status === 'OPEN' && technicians.length === 0) {
        try {
          const people = await api<Technician[]>(
            `/users?role=TECHNICIAN&departmentId=${updated.department.id}`,
          );
          setTechnicians(people);
        } catch (caught) {
          if (caught instanceof ApiError && caught.status === 401) {
            clearToken();
            router.replace('/');
            return;
          }
          setAssignError(
            caught instanceof Error ? caught.message : 'Could not load the technicians',
          );
        }
      }
      try {
        const loadedThread = await api<CommentThread>(`/tickets/${ticket.id}/comments`);
        setThread(loadedThread);
        setCommentError(null);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setCommentError(
          caught instanceof Error ? caught.message : 'Could not load the comments',
        );
      }
      try {
        const loadedPhotos = await api<PhotoList>(`/tickets/${ticket.id}/photos`);
        setPhotos(loadedPhotos);
        setPhotoError(null);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setPhotoError(
          caught instanceof Error ? caught.message : 'Could not load the photos',
        );
      }
    } catch (caught) {
      setStatusError(
        caught instanceof Error ? caught.message : 'Could not update the ticket',
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function onPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ticket) return;
    const input = new FormData(event.currentTarget).get('photo');
    if (!(input instanceof File) || input.size === 0) return;
    setPhotoFormError(null);
    setPhotoPending(true);
    try {
      const body = new FormData();
      body.append('photo', input);
      const created = await api<PublicPhoto>(`/tickets/${ticket.id}/photos`, {
        method: 'POST',
        body,
      });
      setPhotos((current) =>
        current ? { ...current, photos: [...current.photos, created] } : current,
      );
      photoForm.current?.reset();
      toast('Added the photo');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearToken();
        router.replace('/');
        return;
      }
      setPhotoFormError(
        caught instanceof Error ? caught.message : 'Could not add the photo',
      );
    } finally {
      setPhotoPending(false);
    }
  }

  async function onRemovePhoto(photoId: number) {
    if (!ticket) return;
    setPhotoFormError(null);
    setPhotoPending(true);
    try {
      await api(`/tickets/${ticket.id}/photos/${photoId}`, { method: 'DELETE' });
      setPhotos((current) =>
        current
          ? { ...current, photos: current.photos.filter((photo) => photo.id !== photoId) }
          : current,
      );
      setConfirmingPhoto(null);
      toast('Removed the photo');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearToken();
        router.replace('/');
        return;
      }
      setPhotoFormError(
        caught instanceof Error ? caught.message : 'Could not remove the photo',
      );
    } finally {
      setPhotoPending(false);
    }
  }

  async function onComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ticket) return;
    setCommentFormError(null);
    setCommentPending(true);
    try {
      const created = await api<PublicComment>(`/tickets/${ticket.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentBody.trim() }),
      });
      setThread((current) =>
        current ? { ...current, comments: [...current.comments, created] } : current,
      );
      setCommentBody('');
      toast('Added the comment');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearToken();
        router.replace('/');
        return;
      }
      setCommentFormError(
        caught instanceof Error ? caught.message : 'Could not add the comment',
      );
    } finally {
      setCommentPending(false);
    }
  }

  async function onCorrect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ticket) return;
    setCorrectError(null);
    setCorrectPending(true);
    const body: {
      title?: string;
      description?: string;
      location?: string;
      departmentId?: number;
      priority?: Ticket['priority'];
    } = {};
    if (ticket.editable.title) body.title = title;
    if (ticket.editable.description) body.description = description;
    if (ticket.editable.location) body.location = location;
    if (ticket.editable.department) body.departmentId = Number(departmentId);
    if (ticket.editable.priority) body.priority = priority;
    try {
      const updated = await api<Ticket>(`/tickets/${ticket.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setTicket(updated);
      setTitle(updated.title);
      setDescription(updated.description);
      setLocation(updated.location);
      setDepartmentId(String(updated.department.id));
      setPriority(updated.priority);
      setEditing(false);
      toast('Saved the ticket');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearToken();
        router.replace('/');
        return;
      }
      setCorrectError(
        caught instanceof Error ? caught.message : 'Could not save the ticket',
      );
    } finally {
      setCorrectPending(false);
    }
  }

  if (!ready) {
    return <TicketSkeleton />;
  }

  if (hidden || !ticket) {
    return (
      <section className="flex w-full max-w-md flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Ticket</h1>
        <p>{error ?? 'You cannot see this ticket.'}</p>
      </section>
    );
  }

  const canAssign = user?.role === 'ADMIN' && ticket.status === 'OPEN';
  const canMove = ticket.nextAction.some((action) => action.action === 'move');
  const giving =
    !canAssign && ticket.nextAction.some((action) => action.action === 'reassign');
  const assignChoices = giving
    ? technicians.filter((person) => person.id !== ticket.assignee?.id)
    : technicians;
  const statusActions = ticket.nextAction.filter(
    (action): action is { action: StatusAction; status: TicketStatusName } =>
      action.action !== 'reassign' && action.action !== 'move',
  );
  const assignFieldLabel = giving ? 'Another technician' : 'Assign a technician';
  const assignButtonLabel = giving ? 'Give to another technician' : 'Assign';
  const assignPendingLabel = giving ? 'Giving…' : 'Assigning…';
  const assignEmptyLabel = giving
    ? 'No other technician in this department.'
    : 'No technician in this department.';
  const canCorrect =
    ticket.editable.title ||
    ticket.editable.description ||
    ticket.editable.location ||
    ticket.editable.department ||
    ticket.editable.priority;
  const departmentChoices =
    departments.length > 0 ? departments : [ticket.department];

  const activity = [
    ...ticket.history.map((entry) => ({
      kind: 'history' as const,
      id: `history-${entry.id}`,
      at: entry.createdAt,
      who: entry.changedBy.name,
      text: historyChange(entry),
      note: entry.note,
    })),
    ...(thread?.comments ?? []).map((comment) => ({
      kind: 'comment' as const,
      id: `comment-${comment.id}`,
      at: comment.createdAt,
      who: comment.author.name,
      text: comment.body,
      note: null,
    })),
  ].sort((left, right) => left.at.localeCompare(right.at) || left.id.localeCompare(right.id));

  return (
    <article className="flex w-full flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <header className="order-1 flex flex-col gap-3 lg:col-start-1">
        <p className="text-sm text-muted">#{ticket.id}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{ticket.title}</h1>
        <div className="flex flex-wrap gap-2">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
        </div>
        <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted">Department</dt>
          <dd>{ticket.department.name}</dd>
          <dt className="text-muted">Location</dt>
          <dd>{ticket.location}</dd>
          <dt className="text-muted">Creator</dt>
          <dd>{ticket.creator.name}</dd>
          <dt className="text-muted">Assignee</dt>
          <dd>{ticket.assignee?.name ?? 'No assignee'}</dd>
          <dt className="text-muted">Filed</dt>
          <dd>{formatWhen(ticket.createdAt)}</dd>
          <dt className="text-muted">Updated</dt>
          <dd>{formatWhen(ticket.updatedAt)}</dd>
        </dl>
        <p>{ticket.description}</p>
        {canCorrect && !editing ? (
          <Button type="button" variant="secondary" className="w-fit" onClick={() => setEditing(true)}>
            Edit
          </Button>
        ) : null}
      </header>
      {canCorrect && editing ? (
        <form onSubmit={onCorrect} className="flex flex-col gap-3">
          {ticket.editable.title ? (
            <label className="flex flex-col gap-1 text-sm">
              Title
              <TextInput
                required
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
          ) : null}
          {ticket.editable.description ? (
            <label className="flex flex-col gap-1 text-sm">
              Description
              <Textarea
                required
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
              />
            </label>
          ) : null}
          {ticket.editable.location ? (
            <label className="flex flex-col gap-1 text-sm">
              Location
              <TextInput
                required
                value={location}
                onChange={(event) => setLocation(event.target.value)}
              />
            </label>
          ) : null}
          {ticket.editable.department ? (
            <label className="flex flex-col gap-1 text-sm">
              Department
              <Select
                required
                value={departmentId}
                onChange={(event) => setDepartmentId(event.target.value)}
              >
                {departmentChoices.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          {ticket.editable.priority ? (
            <label className="flex flex-col gap-1 text-sm">
              Priority
              <Select
                required
                value={priority}
                onChange={(event) => {
                  const next = priorities.find((level) => level === event.target.value);
                  if (next) setPriority(next);
                }}
              >
                {priorities.map((level) => (
                  <option key={level} value={level}>
                    {priorityLabel(level)}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          {correctError ? <p role="alert" className="text-sm text-danger">{correctError}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={correctPending}>
              {correctPending ? 'Saving…' : 'Save'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={correctPending}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <aside className="order-2 flex flex-col gap-4 lg:col-start-2 lg:row-span-2">
        <h2 className="text-sm font-medium">Actions</h2>
      {canAssign || giving ? (
        <form onSubmit={onAssign} className="flex flex-col gap-3">
          {assignChoices.length === 0 ? (
            <p className="text-sm">{assignEmptyLabel}</p>
          ) : (
            <label className="flex flex-col gap-1 text-sm">
              {assignFieldLabel}
              <Select
                required
                value={assigneeId}
                onChange={(event) => setAssigneeId(event.target.value)}
              >
                <option value="">Choose a technician</option>
                {assignChoices.map((technician) => (
                  <option key={technician.id} value={technician.id}>
                    {technician.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {assignError ? <p role="alert" className="text-sm text-danger">{assignError}</p> : null}
          {assignChoices.length > 0 ? (
            <Button type="submit" disabled={pending}>
              {pending ? assignPendingLabel : assignButtonLabel}
            </Button>
          ) : null}
        </form>
      ) : null}
      {canMove ? (
        <form onSubmit={onMove} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            New department
            <Select
              required
              value={moveDepartmentId}
              onChange={(event) => onMoveDepartment(event.target.value)}
            >
              <option value="">Choose a department</option>
              {departments
                .filter((department) => department.id !== ticket.department.id)
                .map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
            </Select>
          </label>
          {moveDepartmentId && moveTechniciansReady && moveTechnicians.length === 0 ? (
            <p className="text-sm">No technician in this department.</p>
          ) : null}
          {moveDepartmentId && moveTechniciansReady && moveTechnicians.length > 0 ? (
            <label className="flex flex-col gap-1 text-sm">
              Technician
              <Select
                required
                value={moveAssigneeId}
                onChange={(event) => setMoveAssigneeId(event.target.value)}
              >
                <option value="">Choose a technician</option>
                {moveTechnicians.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          {moveError ? <p role="alert" className="text-sm text-danger">{moveError}</p> : null}
          {moveTechnicians.length > 0 ? (
            <Button type="submit" disabled={movePending}>
              {movePending ? 'Moving…' : 'Move'}
            </Button>
          ) : null}
        </form>
      ) : null}
      {statusActions.length > 0 ? (
        <form
          onSubmit={(event) => event.preventDefault()}
          className="flex flex-col gap-3"
        >
          <label className="flex flex-col gap-1 text-sm">
            Note (optional)
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
            />
          </label>
          {statusError ? <p role="alert" className="text-sm text-danger">{statusError}</p> : null}
          {statusActions.map((action) => {
            const labels = actionLabels[action.action];
            return (
              <Button
                key={action.action}
                type="button"
                variant={labels.variant}
                disabled={pendingAction !== null}
                onClick={() => {
                  if (action.action === 'reject' || action.action === 'close') {
                    setConfirming(action.action);
                    return;
                  }
                  void onStatus(action);
                }}
              >
                {pendingAction === action.action ? labels.pendingLabel : labels.label}
              </Button>
            );
          })}
          {confirming ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <p className="text-sm">
                {confirming === 'reject' ? 'Reject this ticket?' : 'Close this ticket?'}
              </p>
              <Button
                type="button"
                variant="danger"
                disabled={pendingAction !== null}
                onClick={() => {
                  const action = statusActions.find((item) => item.action === confirming);
                  setConfirming(null);
                  if (action) void onStatus(action);
                }}
              >
                {confirming === 'reject' ? 'Confirm reject' : 'Confirm close'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={pendingAction !== null}
                onClick={() => setConfirming(null)}
              >
                Cancel
              </Button>
            </div>
          ) : null}
        </form>
      ) : null}
      </aside>
      <div className="order-3 flex flex-col gap-6 lg:col-start-1">
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Photos</h2>
        {photoError ? <p role="alert" className="text-sm text-danger">{photoError}</p> : null}
        <ul className="flex flex-col gap-3">
          {photos?.photos.map((photo) => (
            <li key={photo.id} className="flex flex-col gap-2 text-sm">
              <TicketPhoto ticketId={ticket.id} photo={photo} />
              <p>{photo.fileName}</p>
              {photos.canRemove ? (
                confirmingPhoto === photo.id ? (
                  <div className="flex flex-col gap-2">
                    <p>Remove this photo?</p>
                    <Button
                      type="button"
                      variant="danger"
                      className="w-fit"
                      disabled={photoPending}
                      onClick={() => onRemovePhoto(photo.id)}
                    >
                      {photoPending ? 'Removing…' : 'Confirm remove'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-fit"
                      disabled={photoPending}
                      onClick={() => setConfirmingPhoto(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="danger"
                    disabled={photoPending}
                    onClick={() => setConfirmingPhoto(photo.id)}
                    className="w-fit"
                  >
                    Remove
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
        {photos?.canAdd ? (
          <form ref={photoForm} onSubmit={onPhoto} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              Photo
              <input
                name="photo"
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp"
                required
                className="text-sm"
              />
            </label>
            {photoFormError ? <p role="alert" className="text-sm text-danger">{photoFormError}</p> : null}
            <Button type="submit" disabled={photoPending}>
              {photoPending ? 'Uploading…' : 'Add photo'}
            </Button>
          </form>
        ) : photoFormError ? (
          <p role="alert" className="text-sm text-danger">{photoFormError}</p>
        ) : null}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Activity</h2>
        {commentError ? <p role="alert" className="text-sm text-danger">{commentError}</p> : null}
        <ol className="flex flex-col gap-3">
          {activity.map((entry) => (
            <li key={entry.id} className="text-sm">
              <p>{entry.text}</p>
              <p className="text-muted">
                {entry.who} · {formatWhen(entry.at)}
              </p>
              {entry.note ? <p className="mt-1">{entry.note}</p> : null}
            </li>
          ))}
        </ol>
        {thread?.canComment ? (
          <form onSubmit={onComment} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              Comment
              <Textarea
                value={commentBody}
                onChange={(event) => setCommentBody(event.target.value)}
                rows={3}
              />
            </label>
            {commentFormError ? (
              <p role="alert" className="text-sm text-danger">{commentFormError}</p>
            ) : null}
            <Button type="submit" disabled={commentPending}>
              {commentPending ? 'Commenting…' : 'Comment'}
            </Button>
          </form>
        ) : null}
      </section>
      </div>
    </article>
  );
}

function TicketPhoto({
  ticketId,
  photo,
}: {
  ticketId: number;
  photo: PublicPhoto;
}) {
  const router = useRouter();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let ignore = false;
    let objectUrl: string | null = null;

    apiBlob(`/tickets/${ticketId}/photos/${photo.id}`)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (ignore) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
          return;
        }
        setSrc(objectUrl);
      })
      .catch((caught) => {
        if (ignore) return;
        if (caught instanceof ApiError && caught.status === 401) {
          clearToken();
          router.replace('/');
          return;
        }
        setFailed(true);
      });

    return () => {
      ignore = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photo.id, router, ticketId]);

  if (failed) {
    return <p role="alert" className="text-sm text-danger">Could not load the photo</p>;
  }
  if (!src) {
    return <p className="text-sm text-muted">Loading photo…</p>;
  }
  return (
    // An img request cannot send the Bearer token stored in localStorage.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={photo.fileName}
      className="max-h-64 w-full rounded-lg object-contain"
    />
  );
}

function historyChange(entry: Ticket['history'][number]) {
  if (!entry.fromStatus) {
    return statusLabel(entry.toStatus);
  }
  return `${statusLabel(entry.fromStatus)} to ${statusLabel(entry.toStatus)}`;
}

function formatWhen(value: string) {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
