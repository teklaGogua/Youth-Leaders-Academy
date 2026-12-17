import { describe, expect, it } from 'vitest';
import { getNextRegistrationStep, type RegistrationProgressState } from './registration.progress';

const empty: RegistrationProgressState = {
  step_1_completed_at: null,
  step_2_completed_at: null,
  step_3_completed_at: null,
};

describe('registration resume step', () => {
  it('starts at personal information when no progress exists', () => {
    expect(getNextRegistrationStep(null)).toBe(1);
    expect(getNextRegistrationStep(empty)).toBe(1);
  });

  it('resumes at education after personal information', () => {
    expect(getNextRegistrationStep({ ...empty, step_1_completed_at: '2026-11-27T10:00:00Z' })).toBe(
      2,
    );
  });

  it('resumes at guardian information after education', () => {
    expect(
      getNextRegistrationStep({
        ...empty,
        step_1_completed_at: '2026-11-27T10:00:00Z',
        step_2_completed_at: '2026-11-27T10:05:00Z',
      }),
    ).toBe(3);
  });

  it('advances directly to legal agreements once guardian contact details are saved', () => {
    expect(
      getNextRegistrationStep({
        ...empty,
        step_1_completed_at: '2026-11-27T10:00:00Z',
        step_2_completed_at: '2026-11-27T10:05:00Z',
        step_3_completed_at: '2026-11-27T10:10:00Z',
      }),
    ).toBe(4);
  });
});
