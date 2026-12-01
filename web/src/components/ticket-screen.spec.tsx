import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TicketScreen } from './ticket-screen';

const { replace, router } = vi.hoisted(() => {
  const replace = vi.fn();
  return { replace, router: { replace } };
});

vi.mock('next/navigation', () => ({
  useRouter: () => router,
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children?: ReactNode;
    className?: string;
  }) => createElement('a', { href, className }, children),
}));

const apiOrigin = 'http://localhost:3001/api';

type Person = { id: number; name: string };

type Comment = {
  id: number;
  body: string;
  createdAt: string;
  author: Person;
};

type Status = 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' | 'REJECTED';

type TicketAction =
  | 'start'
  | 'resolve'
  | 'close'
  | 'reopen'
  | 'reject'
  | 'return'
  | 'reassign'
  | 'move';

type Ticket = {
  id: number;
  title: string;
  description: string;
  location: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: Status;
  assignee: Person | null;
  department: { id: number; name: string };
  creator: Person;
  createdAt: string;
  updatedAt: string;
  nextAction: { action: TicketAction; status: Status }[];
  editable: {
    title: boolean;
    description: boolean;
    location: boolean;
    department: boolean;
    priority: boolean;
  };
  history: {
    id: number;
    fromStatus: Status | null;
    toStatus: Status;
    note: string | null;
    createdAt: string;
    changedBy: Person;
  }[];
};

type User = {
  id: number;
  name: string;
  email: string;
  role: 'REPORTER' | 'TECHNICIAN' | 'ADMIN';
  department: { id: number; name: string } | null;
};

type Photo = {
  id: number;
  fileName: string;
  createdAt: string;
};

type PhotoList = {
  photos: Photo[];
  canAdd: boolean;
  canRemove: boolean;
};

const reporter: User = {
  id: 1,
  name: 'Riley Reporter',
  email: 'reporter@example.com',
  role: 'REPORTER',
  department: null,
};

const technician: User = {
  id: 2,
  name: 'Taylor Technician',
  email: 'technician@example.com',
  role: 'TECHNICIAN',
  department: { id: 1, name: 'Facilities' },
};

const admin: User = {
  id: 3,
  name: 'Avery Admin',
  email: 'admin@example.com',
  role: 'ADMIN',
  department: null,
};

const riley: Person = { id: 1, name: 'Riley Reporter' };
const taylor: Person = { id: 2, name: 'Taylor Technician' };

const stillDripping: Comment = {
  id: 1,
  body: 'Still dripping',
  createdAt: '2026-03-15T06:30:00.000Z',
  author: riley,
};

const valveShut: Comment = {
  id: 2,
  body: 'The valve is shut',
  createdAt: '2026-03-15T07:15:00.000Z',
  author: taylor,
};

const leakPhoto: Photo = {
  id: 7,
  fileName: 'leak.png',
  createdAt: '2026-03-15T07:00:00.000Z',
};

const closeOrReopen: Ticket['nextAction'] = [
  { action: 'close', status: 'CLOSED' },
  { action: 'reopen', status: 'IN_PROGRESS' },
];

function ticket(id: number, title: string, overrides: Partial<Ticket> = {}): Ticket {
  return {
    id,
    title,
    description: 'Water on the floor of the boiler room.',
    location: 'Boiler room',
    priority: 'MEDIUM',
    status: 'OPEN',
    assignee: null,
    department: { id: 1, name: 'Facilities' },
    creator: riley,
    createdAt: '2026-03-15T06:00:00.000Z',
    updatedAt: '2026-03-15T08:00:00.000Z',
    nextAction: [],
    editable: {
      title: false,
      description: false,
      location: false,
      department: false,
      priority: false,
    },
    history: [
      {
        id: 1,
        fromStatus: null,
        toStatus: 'OPEN',
        note: null,
        createdAt: '2026-03-15T06:00:00.000Z',
        changedBy: riley,
      },
    ],
    ...overrides,
  };
}

const leakingValve = ticket(12, 'Leaking valve');
const burstPipe = ticket(13, 'Burst pipe');

function localTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type Thread = { comments: Comment[]; canComment: boolean };
type PostedComment = { ticketId: string; body: string };
type StatusBody = { status: string; note?: string };
type MoveBody = { departmentId: number; assigneeId: number };
type CorrectionBody = {
  title?: string;
  description?: string;
  location?: string;
  departmentId?: number;
  priority?: string;
};

type AssignBody = { assigneeId: number };

const requested: { path: string; authorization: string | null }[] = [];

function serve(options: {
  user?: User;
  tickets?: Record<string, Ticket | Response>;
  threads?: Record<string, Thread | Response>;
  photos?: Record<string, PhotoList | Response>;
  onComment?: (ticketId: string, body: string) => Response;
  onStatus?: (ticketId: string, body: StatusBody) => Response;
  onMove?: (ticketId: string, body: MoveBody) => Response;
  onUsers?: (path: string) => Response;
  onCorrect?: (ticketId: string, body: CorrectionBody) => Response;
  onAssign?: (ticketId: string, body: AssignBody) => Response;
  users?: { id: number; name: string }[];
  onPhoto?: (ticketId: string, file: File) => Response;
  onRemovePhoto?: (ticketId: string, photoId: string) => Response;
}) {
  const posted: PostedComment[] = [];
  requested.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const path = url.slice(apiOrigin.length);
      const method = init?.method ?? 'GET';
      requested.push({
        path,
        authorization: new Headers(init?.headers).get('Authorization'),
      });

      if (path === '/auth/me') return json(options.user ?? reporter);
      if (path === '/departments' && method === 'GET') {
        return json([
          { id: 1, name: 'Facilities' },
          { id: 2, name: 'Electrical' },
        ]);
      }
      if (path.startsWith('/users') && method === 'GET') {
        if (options.onUsers) return options.onUsers(path);
        return json(options.users ?? []);
      }

      const assignMatch = path.match(/^\/tickets\/([^/]+)\/assign$/);
      if (assignMatch && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as AssignBody;
        return options.onAssign
          ? options.onAssign(assignMatch[1], body)
          : json({ message: 'That ticket cannot be given to someone else' }, 400);
      }

      const ticketMatch = path.match(/^\/tickets\/([^/]+)$/);
      if (ticketMatch && method === 'GET') {
        const found = options.tickets?.[ticketMatch[1]];
        if (!found) return json({ message: 'Ticket not found' }, 404);
        return found instanceof Response ? found : json(found);
      }
      if (ticketMatch && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as CorrectionBody;
        return options.onCorrect
          ? options.onCorrect(ticketMatch[1], body)
          : json({ message: 'Nothing to correct' }, 400);
      }

      const commentMatch = path.match(/^\/tickets\/([^/]+)\/comments$/);
      if (commentMatch && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { body: string };
        posted.push({ ticketId: commentMatch[1], body: body.body });
        return options.onComment
          ? options.onComment(commentMatch[1], body.body)
          : json({ message: 'This ticket accepts no new comment' }, 400);
      }
      if (commentMatch && method === 'GET') {
        const thread = options.threads?.[commentMatch[1]];
        if (!thread) return json({ message: 'Could not load the comments' }, 500);
        return thread instanceof Response ? thread : json(thread);
      }

      const photoMatch = path.match(/^\/tickets\/([^/]+)\/photos$/);
      if (photoMatch && method === 'POST') {
        const file = init?.body instanceof FormData ? init.body.get('photo') : null;
        if (!(file instanceof File)) return json({ message: 'Expected a photo' }, 400);
        return options.onPhoto
          ? options.onPhoto(photoMatch[1], file)
          : json({ message: 'This ticket accepts no new photo' }, 400);
      }
      if (photoMatch && method === 'GET') {
        const list = options.photos?.[photoMatch[1]];
        if (!list) return json({ photos: [], canAdd: false, canRemove: false });
        return list instanceof Response ? list : json(list);
      }

      const photoFileMatch = path.match(/^\/tickets\/([^/]+)\/photos\/([^/]+)$/);
      if (photoFileMatch && method === 'DELETE') {
        return options.onRemovePhoto
          ? options.onRemovePhoto(photoFileMatch[1], photoFileMatch[2])
          : new Response(null, { status: 204 });
      }
      if (photoFileMatch && method === 'GET') {
        return new Response(Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }

      const moveMatch = path.match(/^\/tickets\/([^/]+)\/move$/);
      if (moveMatch && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as MoveBody;
        return options.onMove
          ? options.onMove(moveMatch[1], body)
          : json({ message: 'That ticket cannot be moved' }, 400);
      }

      const statusMatch = path.match(/^\/tickets\/([^/]+)\/status$/);
      if (statusMatch && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as StatusBody;
        return options.onStatus
          ? options.onStatus(statusMatch[1], body)
          : json({ message: 'That status change is not allowed' }, 400);
      }

      return json({ message: `Unexpected ${method} ${path}` }, 500);
    }),
  );
  return posted;
}

function section(name: string) {
  const heading = screen.getByRole('heading', { name });
  const found = heading.closest('section');
  if (!(found instanceof HTMLElement)) throw new Error(`No ${name} section`);
  return found;
}

function activityItems() {
  return within(section('Activity')).getAllByRole('listitem');
}

function resolvedTicket() {
  return ticket(12, 'Leaking valve', {
    status: 'RESOLVED',
    assignee: taylor,
    nextAction: closeOrReopen,
  });
}

beforeEach(() => {
  localStorage.setItem('access_token', 'token');
  replace.mockReset();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('TicketScreen comments', () => {
  it('shows comments and history together, oldest first', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [stillDripping, valveShut], canComment: true } },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByRole('heading', { name: 'Activity' })).toBeInTheDocument();

    const items = activityItems();
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Open'),
      expect.stringContaining('Still dripping'),
      expect.stringContaining('The valve is shut'),
    ]);
    expect(items[1]).toHaveTextContent('Still dripping');
    expect(items[1]).toHaveTextContent(`Riley Reporter · ${localTime(stillDripping.createdAt)}`);
    expect(items[2]).toHaveTextContent('The valve is shut');
    expect(items[2]).toHaveTextContent(`Taylor Technician · ${localTime(valveShut.createdAt)}`);
  });

  it('shows the comment form when the ticket still accepts a comment', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [], canComment: true } },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByRole('textbox', { name: 'Comment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comment' })).toBeEnabled();
  });

  it('keeps the thread and omits the form when the ticket accepts no new comment', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [stillDripping], canComment: false } },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByText('Still dripping')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Comment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comment' })).not.toBeInTheDocument();
  });

  it('appends a trimmed comment and clears the field', async () => {
    const created: Comment = {
      id: 3,
      body: 'Still dripping',
      createdAt: '2026-03-15T08:00:00.000Z',
      author: riley,
    };
    const posted = serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [valveShut], canComment: true } },
      onComment: () => json(created, 201),
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();
    const field = await screen.findByRole('textbox', { name: 'Comment' });
    await user.type(field, '  Still dripping  ');
    await user.click(screen.getByRole('button', { name: 'Comment' }));

    await waitFor(() => {
      expect(activityItems()).toHaveLength(3);
    });
    const items = activityItems();
    expect(items[1]).toHaveTextContent('The valve is shut');
    expect(items[2]).toHaveTextContent('Still dripping');
    expect(field).toHaveValue('');
    expect(posted).toEqual([{ ticketId: '12', body: 'Still dripping' }]);
  });

  it('keeps the typed comment and shows the refusal under the form', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [stillDripping], canComment: true } },
      onComment: () => json({ message: 'This ticket accepts no new comment' }, 400),
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();
    const field = await screen.findByRole('textbox', { name: 'Comment' });
    await user.type(field, 'Too late');
    await user.click(screen.getByRole('button', { name: 'Comment' }));

    expect(await screen.findByText('This ticket accepts no new comment')).toBeInTheDocument();
    expect(field).toHaveValue('Too late');
    expect(activityItems()).toHaveLength(2);
  });

  it('shows the error and keeps the ticket when the thread cannot be loaded', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': json({ message: 'Could not load the comments' }, 500) },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByRole('heading', { name: 'Leaking valve' })).toBeInTheDocument();
    expect(screen.getByText('Could not load the comments')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Comment' })).not.toBeInTheDocument();
  });

  it('returns to sign-in when loading the thread is unauthorized', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': json({ message: 'Unauthorized' }, 401) },
    });

    render(<TicketScreen id="12" />);

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Leaking valve' })).not.toBeInTheDocument();
  });

  it('returns to sign-in when adding a comment is unauthorized', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [], canComment: true } },
      onComment: () => json({ message: 'Unauthorized' }, 401),
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: 'Comment' }), 'Still dripping');
    await user.click(screen.getByRole('button', { name: 'Comment' }));

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(localStorage.getItem('access_token')).toBeNull();
  });

  it('shows no comment form when the person cannot see the ticket', async () => {
    serve({
      tickets: { '12': json({ message: 'Ticket not found' }, 404) },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByText('You cannot see this ticket.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Activity' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comment' })).not.toBeInTheDocument();
  });

  it('drops the previous draft and shows the next ticket thread', async () => {
    serve({
      tickets: { '12': leakingValve, '13': burstPipe },
      threads: {
        '12': { comments: [stillDripping], canComment: true },
        '13': { comments: [valveShut], canComment: true },
      },
    });

    const view = render(<TicketScreen id="12" />);
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: 'Comment' }), 'Bring a wrench');
    view.rerender(<TicketScreen id="13" />);

    expect(await screen.findByRole('heading', { name: 'Burst pipe' })).toBeInTheDocument();
    expect(await screen.findByText('The valve is shut')).toBeInTheDocument();
    expect(screen.queryByText('Still dripping')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Comment' })).toHaveValue('');
  });
});

describe('TicketScreen photos and next action', () => {
  it('shows the photo, and Close and Reopen, to the creator of a resolved ticket', async () => {
    serve({
      tickets: { '12': resolvedTicket() },
      threads: { '12': { comments: [], canComment: false } },
      photos: { '12': { photos: [leakPhoto], canAdd: false, canRemove: false } },
    });

    render(<TicketScreen id="12" />);

    const image = await screen.findByRole('img', { name: leakPhoto.fileName });
    expect(image).toHaveAttribute('src', expect.stringMatching(/^blob:/));
    expect(within(section('Photos')).getByText(leakPhoto.fileName)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Photos' }).compareDocumentPosition(
        screen.getByRole('heading', { name: 'Activity' }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);

    expect(screen.getByText('Resolved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeEnabled();
    expect(screen.getByRole('textbox', { name: 'Note (optional)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add photo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    expect(request(`/tickets/12/photos/${leakPhoto.id}`)?.authorization).toBe('Bearer token');
  });

  it('lets the assignee add a photo on a resolved ticket, and hides Close and Reopen', async () => {
    const added: { ticketId: string; name: string }[] = [];
    serve({
      user: technician,
      tickets: {
        '12': ticket(12, 'Leaking valve', {
          status: 'RESOLVED',
          assignee: taylor,
          nextAction: [],
        }),
      },
      threads: { '12': { comments: [], canComment: false } },
      photos: { '12': { photos: [], canAdd: true, canRemove: false } },
      onPhoto: (ticketId, file) => {
        added.push({ ticketId, name: file.name });
        return json(
          { id: 8, fileName: file.name, createdAt: '2026-03-15T09:00:00.000Z' },
          201,
        );
      },
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();

    expect(await screen.findByRole('heading', { name: 'Leaking valve' })).toBeInTheDocument();
    expect(screen.getByText('Resolved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Note (optional)' })).not.toBeInTheDocument();

    await submitPhoto(user, 'leak.png');

    expect(await screen.findByRole('img', { name: 'leak.png' })).toBeInTheDocument();
    expect(within(section('Photos')).getByText('leak.png')).toBeInTheDocument();
    expect(added).toEqual([{ ticketId: '12', name: 'leak.png' }]);
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it('shows Close and Reopen to an admin, who can remove a photo', async () => {
    const removed: string[] = [];
    serve({
      user: admin,
      tickets: { '12': resolvedTicket() },
      threads: { '12': { comments: [], canComment: false } },
      photos: { '12': { photos: [leakPhoto], canAdd: false, canRemove: true } },
      onRemovePhoto: (ticketId, photoId) => {
        removed.push(`${ticketId}/${photoId}`);
        return new Response(null, { status: 204 });
      },
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();

    expect(await screen.findByRole('img', { name: leakPhoto.fileName })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Add photo' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('Remove this photo?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm remove' }));

    await waitFor(() => {
      expect(screen.queryByRole('img', { name: leakPhoto.fileName })).not.toBeInTheDocument();
    });
    expect(within(section('Photos')).queryByText(leakPhoto.fileName)).not.toBeInTheDocument();
    expect(removed).toEqual([`12/${leakPhoto.id}`]);
  });

  it('reopens a resolved ticket and shows it back in progress', async () => {
    const resolved = resolvedTicket();
    const posted: StatusBody[] = [];
    serve({
      tickets: { '12': resolved },
      threads: { '12': { comments: [], canComment: false } },
      photos: { '12': { photos: [leakPhoto], canAdd: false, canRemove: false } },
      onStatus: (_ticketId, body) => {
        posted.push(body);
        return json(
          ticket(12, 'Leaking valve', {
            status: 'IN_PROGRESS',
            assignee: taylor,
            nextAction: [],
            history: [
              ...resolved.history,
              {
                id: 2,
                fromStatus: 'RESOLVED',
                toStatus: 'IN_PROGRESS',
                note: 'Still wet',
                createdAt: '2026-03-15T10:00:00.000Z',
                changedBy: riley,
              },
            ],
          }),
        );
      },
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();
    await user.type(
      await screen.findByRole('textbox', { name: 'Note (optional)' }),
      '  Still wet  ',
    );
    await user.click(screen.getByRole('button', { name: 'Reopen' }));

    expect(await screen.findByText('In progress')).toBeInTheDocument();
    expect(screen.getByText('Resolved to In progress')).toBeInTheDocument();
    expect(screen.getByText('Still wet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Note (optional)' })).not.toBeInTheDocument();
    expect(posted).toEqual([{ status: 'IN_PROGRESS', note: 'Still wet' }]);
  });

  it('lets an admin reject an open ticket', async () => {
    const open = ticket(12, 'Leaking valve', {
      nextAction: [{ action: 'reject', status: 'REJECTED' }],
    });
    const posted: StatusBody[] = [];
    serve({
      user: admin,
      tickets: { '12': open },
      threads: { '12': { comments: [], canComment: true } },
      onStatus: (_ticketId, body) => {
        posted.push(body);
        return json(
          ticket(12, 'Leaking valve', {
            status: 'REJECTED',
            nextAction: [{ action: 'return', status: 'OPEN' }],
            history: [
              ...open.history,
              {
                id: 2,
                fromStatus: 'OPEN',
                toStatus: 'REJECTED',
                note: 'Not maintenance',
                createdAt: '2026-03-15T10:00:00.000Z',
                changedBy: { id: admin.id, name: admin.name },
              },
            ],
          }),
        );
      },
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();

    expect(await screen.findByRole('button', { name: 'Reject' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Return to open' })).not.toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Note (optional)' }), '  Not maintenance  ');
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByText('Reject this ticket?')).toBeInTheDocument();
    expect(screen.queryByText('Open to Rejected')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm reject' }));

    expect(await screen.findByText('Rejected')).toBeInTheDocument();
    expect(screen.getByText('Open to Rejected')).toBeInTheDocument();
    expect(screen.getByText('Not maintenance')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return to open' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(posted).toEqual([{ status: 'REJECTED', note: 'Not maintenance' }]);
  });

  it('lets the creator send a rejected ticket back to open', async () => {
    const rejected = ticket(12, 'Leaking valve', {
      status: 'REJECTED',
      nextAction: [{ action: 'return', status: 'OPEN' }],
    });
    const posted: StatusBody[] = [];
    serve({
      tickets: { '12': rejected },
      threads: { '12': { comments: [], canComment: false } },
      onStatus: (_ticketId, body) => {
        posted.push(body);
        return json(
          ticket(12, 'Leaking valve', {
            status: 'OPEN',
            nextAction: [],
            editable: {
              title: true,
              description: true,
              location: true,
              department: true,
              priority: false,
            },
            history: [
              ...rejected.history,
              {
                id: 2,
                fromStatus: 'REJECTED',
                toStatus: 'OPEN',
                note: 'This is a real leak',
                createdAt: '2026-03-15T11:00:00.000Z',
                changedBy: riley,
              },
            ],
          }),
        );
      },
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();

    expect(await screen.findByRole('button', { name: 'Return to open' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    await user.type(
      screen.getByRole('textbox', { name: 'Note (optional)' }),
      '  This is a real leak  ',
    );
    await user.click(screen.getByRole('button', { name: 'Return to open' }));

    expect(await screen.findByText('Rejected to Open')).toBeInTheDocument();
    expect(screen.getByText('This is a real leak')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to open' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('option', { name: 'Electrical' })).toBeInTheDocument();
    expect(posted).toEqual([{ status: 'OPEN', note: 'This is a real leak' }]);
  });

  it('hides Reject when the open ticket offers no reject action', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [], canComment: true } },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByRole('heading', { name: 'Leaking valve' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to open' })).not.toBeInTheDocument();
  });

  it('shows the ticket when the photos cannot be loaded', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [stillDripping], canComment: true } },
      photos: { '12': json({ message: 'Could not load the photos' }, 500) },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByRole('heading', { name: 'Leaking valve' })).toBeInTheDocument();
    expect(screen.getByText('Could not load the photos')).toBeInTheDocument();
    expect(screen.getByText('Still dripping')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add photo' })).not.toBeInTheDocument();
  });

  it('returns to sign-in when loading the photos is unauthorized', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [], canComment: true } },
      photos: { '12': json({ message: 'Unauthorized' }, 401) },
    });

    render(<TicketScreen id="12" />);

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Leaking valve' })).not.toBeInTheDocument();
  });
});

const sam: Person = { id: 4, name: 'Sam Facilities' };

describe('TicketScreen reassignment', () => {
  function assignedTicket(overrides: Partial<Ticket> = {}) {
    return ticket(12, 'Leaking valve', {
      status: 'ASSIGNED',
      assignee: taylor,
      nextAction: [{ action: 'reassign', status: 'ASSIGNED' }],
      ...overrides,
    });
  }

  it('lets an admin give a resolved ticket to another technician in the department', async () => {
    const resolved = ticket(12, 'Leaking valve', {
      status: 'RESOLVED',
      assignee: taylor,
      nextAction: [
        { action: 'close', status: 'CLOSED' },
        { action: 'reopen', status: 'IN_PROGRESS' },
        { action: 'reassign', status: 'ASSIGNED' },
      ],
    });
    let sent: AssignBody | undefined;
    serve({
      user: admin,
      users: [taylor, sam],
      tickets: { '12': resolved },
      threads: { '12': { comments: [], canComment: false } },
      onAssign: (_ticketId, body) => {
        sent = body;
        return json(
          ticket(12, 'Leaking valve', {
            status: 'ASSIGNED',
            assignee: sam,
            nextAction: [{ action: 'reassign', status: 'ASSIGNED' }],
            history: [
              ...resolved.history,
              {
                id: 2,
                fromStatus: 'RESOLVED',
                toStatus: 'ASSIGNED',
                note: 'Taylor Technician to Sam Facilities',
                createdAt: '2026-03-15T08:00:00.000Z',
                changedBy: { id: admin.id, name: admin.name },
              },
            ],
          }),
        );
      },
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();

    expect(await screen.findByRole('button', { name: 'Close' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeEnabled();
    const select = screen.getByRole('combobox', { name: 'Another technician' });
    expect(within(select).getByRole('option', { name: 'Sam Facilities' })).toBeInTheDocument();
    expect(within(select).queryByRole('option', { name: 'Taylor Technician' })).not.toBeInTheDocument();
    expect(request('/users?role=TECHNICIAN&departmentId=1')?.authorization).toBe('Bearer token');

    await user.selectOptions(select, '4');
    await user.click(screen.getByRole('button', { name: 'Give to another technician' }));

    expect(await screen.findByText('Assigned')).toBeInTheDocument();
    expect(screen.getByText('Taylor Technician to Sam Facilities')).toBeInTheDocument();
    expect(screen.getByText('Resolved to Assigned')).toBeInTheDocument();
    expect(screen.getByText('Sam Facilities')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('combobox', { name: 'Another technician' })).queryByRole('option', { name: 'Sam Facilities' })).not.toBeInTheDocument();
    expect(sent).toEqual({ assigneeId: 4 });
  });

  it('hides the control when the ticket offers no reassignment', async () => {
    serve({
      user: admin,
      users: [taylor, sam],
      tickets: { '12': resolvedTicket() },
      threads: { '12': { comments: [], canComment: false } },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Another technician' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Give to another technician' })).not.toBeInTheDocument();
  });

  it('says when the department has no other technician', async () => {
    serve({
      user: admin,
      users: [taylor],
      tickets: { '12': assignedTicket() },
      threads: { '12': { comments: [], canComment: true } },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByText('No other technician in this department.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Give to another technician' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Another technician' })).not.toBeInTheDocument();
  });

  it('keeps the choice and shows the refusal', async () => {
    serve({
      user: admin,
      users: [taylor, sam],
      tickets: { '12': assignedTicket() },
      threads: { '12': { comments: [], canComment: true } },
      onAssign: () =>
        json({ message: "Assignee must be a technician in the ticket's department" }, 400),
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();
    const select = await screen.findByRole('combobox', { name: 'Another technician' });
    await user.selectOptions(select, '4');
    await user.click(screen.getByRole('button', { name: 'Give to another technician' }));

    expect(
      await screen.findByText("Assignee must be a technician in the ticket's department"),
    ).toBeInTheDocument();
    expect(select).toHaveValue('4');
    expect(screen.getByText('Taylor Technician')).toBeInTheDocument();
    expect(screen.getByText('Assigned')).toBeInTheDocument();
  });
});

const creatorFields = {
  title: true,
  description: true,
  location: true,
  department: true,
  priority: false,
};

const adminFields = {
  title: false,
  description: false,
  location: false,
  department: true,
  priority: true,
};

describe('TicketScreen correction', () => {
  it('shows the creator fields and no priority control', async () => {
    serve({
      tickets: { '12': ticket(12, 'Leaking valve', { editable: creatorFields }) },
      threads: { '12': { comments: [], canComment: false } },
    });

    render(<TicketScreen id="12" />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Leaking valve');
    expect(screen.getByRole('textbox', { name: 'Description' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Location' })).toBeInTheDocument();
    expect(await screen.findByRole('combobox', { name: 'Department' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Priority' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('shows priority and department for an admin', async () => {
    serve({
      user: admin,
      tickets: { '12': ticket(12, 'Leaking valve', { editable: adminFields }) },
      threads: { '12': { comments: [], canComment: true } },
    });

    render(<TicketScreen id="12" />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveValue('MEDIUM');
    expect(screen.getByRole('combobox', { name: 'Department' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Title' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Description' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Location' })).not.toBeInTheDocument();
  });

  it('hides the form when nothing is editable', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [], canComment: false } },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByRole('heading', { name: 'Leaking valve' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('moves the ticket when the admin names the new department and a technician', async () => {
    const sam = { id: 9, name: 'Sam Electrical' };
    const assigned = ticket(12, 'Leaking valve', {
      status: 'ASSIGNED',
      assignee: taylor,
      nextAction: [{ action: 'move', status: 'ASSIGNED' }],
    });
    let sent: MoveBody | undefined;
    const users: string[] = [];
    serve({
      user: admin,
      tickets: { '12': assigned },
      threads: { '12': { comments: [], canComment: true } },
      onUsers: (path) => {
        users.push(path);
        if (path.includes('departmentId=2')) return json([sam]);
        return json([{ id: taylor.id, name: taylor.name }]);
      },
      onMove: (_ticketId, body) => {
        sent = body;
        return json(
          ticket(12, 'Leaking valve', {
            status: 'ASSIGNED',
            assignee: sam,
            department: { id: 2, name: 'Electrical' },
            nextAction: [{ action: 'move', status: 'ASSIGNED' }],
            history: [
              ...assigned.history,
              {
                id: 2,
                fromStatus: 'ASSIGNED',
                toStatus: 'ASSIGNED',
                note: null,
                createdAt: '2026-03-15T11:00:00.000Z',
                changedBy: { id: admin.id, name: admin.name },
              },
            ],
          }),
        );
      },
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();

    const newDepartment = await screen.findByRole('combobox', { name: 'New department' });
    expect(within(newDepartment).getByRole('option', { name: 'Electrical' })).toBeInTheDocument();
    expect(within(newDepartment).queryByRole('option', { name: 'Facilities' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Technician' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move' })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'New department' }), '2');
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Technician' }), '9');
    expect(screen.getByRole('option', { name: 'Sam Electrical' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Taylor Technician' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move' }));

    expect(await screen.findByText('Assigned to Assigned')).toBeInTheDocument();
    expect(screen.getByText('Department').nextElementSibling).toHaveTextContent('Electrical');
    expect(screen.getByText('Assignee').nextElementSibling).toHaveTextContent('Sam Electrical');
    expect(sent).toEqual({ departmentId: 2, assigneeId: 9 });
    expect(users).toEqual(['/users?role=TECHNICIAN&departmentId=2']);
  });

  it('hides the move control when the ticket offers no move', async () => {
    serve({
      user: admin,
      tickets: { '12': ticket(12, 'Leaking valve', { editable: adminFields }) },
      threads: { '12': { comments: [], canComment: false } },
    });

    render(<TicketScreen id="12" />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('combobox', { name: 'Department' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'New department' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move' })).not.toBeInTheDocument();
  });

  it('saves the creator fields and shows the new title', async () => {
    const open = ticket(12, 'Leaking valve', { editable: creatorFields });
    let sent: CorrectionBody | undefined;
    serve({
      tickets: { '12': open },
      threads: { '12': { comments: [], canComment: false } },
      onCorrect: (_ticketId, body) => {
        sent = body;
        return json({ ...open, title: 'Burst pipe' });
      },
    });

    render(<TicketScreen id="12" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const title = screen.getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'Burst pipe');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('heading', { name: 'Burst pipe' })).toBeInTheDocument();
    expect(sent).toEqual({
      title: 'Burst pipe',
      description: 'Water on the floor of the boiler room.',
      location: 'Boiler room',
      departmentId: 1,
    });
  });
});

function request(path: string) {
  return requested.find((entry) => entry.path === path);
}

// jsdom reports a required file input as empty after a file is chosen, and FormData
// copies that file with size 0, so the screen treats it as no photo. This submits
// the chosen file the way Add photo does in a browser.
async function submitPhoto(user: ReturnType<typeof userEvent.setup>, fileName: string) {
  const input = screen.getByLabelText('Photo') as HTMLInputElement;
  await user.upload(input, new File(['leak'], fileName, { type: 'image/png' }));
  const chosen = input.files?.[0];
  if (!chosen) throw new Error('No photo chosen');
  const photo: File = chosen;
  input.required = false;
  const Original = window.FormData;
  window.FormData = class extends Original {
    constructor(form?: HTMLFormElement) {
      super(form);
      if (form === input.form) this.set(input.name, photo, photo.name);
    }
  };
  try {
    await user.click(screen.getByRole('button', { name: 'Add photo' }));
  } finally {
    window.FormData = Original;
  }
}
