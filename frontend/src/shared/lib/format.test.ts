import { describe, expect, it } from 'vitest';

import { dateTime, fileSize, timeAgo, toLocalInput } from '@/shared/lib/format';

const now = new Date('2026-12-05T12:00:00Z');
const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();

describe('format', () => {
  it('says how long ago something happened', () => {
    expect(timeAgo(ago(10), now)).toBe('just now');
    expect(timeAgo(ago(5 * 60), now)).toBe('5 minutes ago');
    expect(timeAgo(ago(3 * 3600), now)).toBe('3 hours ago');
    expect(timeAgo(ago(24 * 3600), now)).toBe('yesterday');
    expect(timeAgo(ago(14 * 24 * 3600), now)).toBe('2 weeks ago');
    expect(timeAgo(ago(400 * 24 * 3600), now)).toBe('last year');
    expect(timeAgo(new Date(now.getTime() + 2 * 3600 * 1000).toISOString(), now)).toBe(
      'in 2 hours',
    );
  });

  it('formats file sizes', () => {
    expect(fileSize(340)).toBe('340 B');
    expect(fileSize(12 * 1024)).toBe('12 KB');
    expect(fileSize(1.25 * 1024 * 1024)).toBe('1.3 MB');
    expect(fileSize(25 * 1024 * 1024)).toBe('25 MB');
  });

  it('shows the year only for other years', () => {
    const local = new Date(2026, 11, 12, 18, 5);
    expect(dateTime(local.toISOString(), now)).toBe('Dec 12, 18:05');
    expect(dateTime(new Date(2025, 0, 3, 9, 0).toISOString(), now)).toBe('Jan 3, 2025, 09:00');
  });

  it('fills a datetime-local input in local time', () => {
    expect(toLocalInput(new Date(2026, 2, 4, 7, 9).toISOString())).toBe('2026-03-04T07:09');
  });
});
