import { describe, expect, it } from 'vitest';
import { updatedLabel } from './updated-label';

const now = Date.parse('2026-03-15T12:00:00.000Z');

describe('updatedLabel', () => {
  it('describes how long ago a ticket was updated', () => {
    expect(updatedLabel('2026-03-15T11:59:30.000Z', now)).toBe('updated just now');
    expect(updatedLabel('2026-03-15T11:55:00.000Z', now)).toBe('updated 5 min ago');
    expect(updatedLabel('2026-03-15T11:00:00.000Z', now)).toBe('updated 1 hour ago');
    expect(updatedLabel('2026-03-15T09:00:00.000Z', now)).toBe('updated 3 hours ago');
    expect(updatedLabel('2026-03-14T12:00:00.000Z', now)).toBe('updated 1 day ago');
    expect(updatedLabel('2026-03-12T12:00:00.000Z', now)).toBe('updated 3 days ago');
  });
});
