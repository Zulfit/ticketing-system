import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Priority, TicketStatus } from '@/lib/api';
import { PriorityBadge, StatusBadge } from './badge';
import { Button } from './button';
import { Card } from './card';
import { Select, Textarea, TextInput } from './fields';

const statuses: Array<[TicketStatus, string]> = [
  ['OPEN', 'Open'],
  ['ASSIGNED', 'Assigned'],
  ['IN_PROGRESS', 'In progress'],
  ['RESOLVED', 'Resolved'],
  ['CLOSED', 'Closed'],
  ['REJECTED', 'Rejected'],
];

const priorityLevels: Array<[Priority, string]> = [
  ['LOW', 'Low'],
  ['MEDIUM', 'Medium'],
  ['HIGH', 'High'],
  ['URGENT', 'Urgent'],
];

afterEach(() => {
  cleanup();
});

describe('status and priority badges', () => {
  it('shows the glossary word for every status', () => {
    render(
      <>
        {statuses.map(([status]) => (
          <StatusBadge key={status} status={status} />
        ))}
      </>,
    );

    for (const [status, label] of statuses) {
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.queryByText(status)).not.toBeInTheDocument();
    }
  });

  it('shows the glossary word for every priority', () => {
    render(
      <>
        {priorityLevels.map(([priority]) => (
          <PriorityBadge key={priority} priority={priority} />
        ))}
      </>,
    );

    for (const [priority, label] of priorityLevels) {
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.queryByText(priority)).not.toBeInTheDocument();
    }
  });
});

describe('button', () => {
  it('runs its action and ignores a click while disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <>
        <Button type="button" onClick={onClick}>
          Save
        </Button>
        <Button type="button" disabled onClick={onClick}>
          Delete department
        </Button>
      </>,
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Delete department' }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Delete department' })).toBeDisabled();
  });
});

function EmailField() {
  const [value, setValue] = useState('');
  return (
    <label>
      Email
      <TextInput type="email" value={value} onChange={(event) => setValue(event.target.value)} />
    </label>
  );
}

function DepartmentField() {
  const [value, setValue] = useState('');
  return (
    <label>
      Department
      <Select value={value} onChange={(event) => setValue(event.target.value)}>
        <option value="">Choose a department</option>
        <option value="1">Facilities</option>
      </Select>
    </label>
  );
}

function CommentField() {
  const [value, setValue] = useState('');
  return (
    <label>
      Comment
      <Textarea value={value} onChange={(event) => setValue(event.target.value)} />
    </label>
  );
}

describe('fields', () => {
  it('accepts typed email, a chosen department, and a comment', async () => {
    const user = userEvent.setup();
    render(
      <>
        <EmailField />
        <DepartmentField />
        <CommentField />
      </>,
    );

    await user.type(screen.getByRole('textbox', { name: 'Email' }), 'riley@example.com');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Department' }), '1');
    await user.type(screen.getByRole('textbox', { name: 'Comment' }), 'Still dripping');

    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveValue('riley@example.com');
    expect(screen.getByRole('combobox', { name: 'Department' })).toHaveValue('1');
    expect(screen.getByRole('textbox', { name: 'Comment' })).toHaveValue('Still dripping');
  });
});

describe('card', () => {
  it('shows the content placed in it', () => {
    render(
      <Card>
        <h2>Facilities</h2>
        <p>Handles maintenance for the building.</p>
      </Card>,
    );

    expect(screen.getByRole('heading', { name: 'Facilities' })).toBeInTheDocument();
    expect(screen.getByText('Handles maintenance for the building.')).toBeInTheDocument();
  });
});
