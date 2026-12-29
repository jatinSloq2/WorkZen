import { describe, expect, it } from 'vitest';
import { guideFor } from './topic';

describe('guideFor', () => {
  it('finds the guide for a page', () => {
    expect(guideFor('/w/acme')).toBe('overview');
    expect(guideFor('/w/acme/issues/WEB-1')).toBe('issues');
    expect(guideFor('/w/acme/settings/holidays')).toBe('holidays');
    expect(guideFor('/w/acme/settings')).toBe('settings');
    expect(guideFor('/w/acme/calendar/timeline')).toBe('calendar');
    expect(guideFor('/w/acme/help')).toBeNull();
    expect(guideFor('/new-workspace')).toBeNull();
  });
});
