import type { Priority, TicketStatus } from './api';

export const statusLabels: Record<TicketStatus, string> = {
  OPEN: 'Open',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
  REJECTED: 'Rejected',
};

export const priorityLabels: Record<Priority, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export const statuses = Object.keys(statusLabels) as TicketStatus[];
export const priorities = Object.keys(priorityLabels) as Priority[];

export function statusLabel(status: TicketStatus) {
  return statusLabels[status];
}

export function priorityLabel(priority: Priority) {
  return priorityLabels[priority];
}
