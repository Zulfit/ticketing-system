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

type Ticket = {
  id: number;
  title: string;
  description: string;
  location: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' | 'REJECTED';
  assignee: Person | null;
  department: { id: number; name: string };
  creator: Person;
  nextAction: null;
  history: {
    id: number;
    fromStatus: Ticket['status'] | null;
    toStatus: Ticket['status'];
    note: string | null;
    createdAt: string;
    changedBy: Person;
  }[];
};

const reporter = {
  id: 1,
  name: 'Riley Reporter',
  email: 'reporter@example.com',
  role: 'REPORTER',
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

function ticket(id: number, title: string): Ticket {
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
    nextAction: null,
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

function serve(options: {
  tickets?: Record<string, Ticket | Response>;
  threads?: Record<string, Thread | Response>;
  onComment?: (ticketId: string, body: string) => Response;
}) {
  const posted: PostedComment[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const path = url.slice(apiOrigin.length);
      const method = init?.method ?? 'GET';

      if (path === '/auth/me') return json(reporter);

      const ticketMatch = path.match(/^\/tickets\/([^/]+)$/);
      if (ticketMatch && method === 'GET') {
        const found = options.tickets?.[ticketMatch[1]];
        if (!found) return json({ message: 'Ticket not found' }, 404);
        return found instanceof Response ? found : json(found);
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

      return json({ message: `Unexpected ${method} ${path}` }, 500);
    }),
  );
  return posted;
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
  it('shows the thread above history, oldest first, with the author and the time', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': { comments: [stillDripping, valveShut], canComment: true } },
    });

    render(<TicketScreen id="12" />);

    const commentsHeading = await screen.findByRole('heading', { name: 'Comments' });
    const historyHeading = screen.getByRole('heading', { name: 'History' });
    expect(
      commentsHeading.compareDocumentPosition(historyHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);

    const [commentList] = screen.getAllByRole('list');
    const items = within(commentList).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Still dripping');
    expect(items[0]).toHaveTextContent(`Riley Reporter · ${localTime(stillDripping.createdAt)}`);
    expect(items[1]).toHaveTextContent('The valve is shut');
    expect(items[1]).toHaveTextContent(`Taylor Technician · ${localTime(valveShut.createdAt)}`);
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
      const [commentList] = screen.getAllByRole('list');
      expect(within(commentList).getAllByRole('listitem')).toHaveLength(2);
    });
    const [commentList] = screen.getAllByRole('list');
    const items = within(commentList).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('The valve is shut');
    expect(items[1]).toHaveTextContent('Still dripping');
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
    const [commentList] = screen.getAllByRole('list');
    expect(within(commentList).getAllByRole('listitem')).toHaveLength(1);
  });

  it('shows the error and keeps the ticket when the thread cannot be loaded', async () => {
    serve({
      tickets: { '12': leakingValve },
      threads: { '12': json({ message: 'Could not load the comments' }, 500) },
    });

    render(<TicketScreen id="12" />);

    expect(await screen.findByRole('heading', { name: 'Leaking valve' })).toBeInTheDocument();
    expect(screen.getByText('Could not load the comments')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'History' })).toBeInTheDocument();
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
    expect(screen.queryByRole('heading', { name: 'Comments' })).not.toBeInTheDocument();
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
