import { z } from 'zod';

export type PasswordRequirement = {
  key: 'length' | 'uppercase' | 'number' | 'symbol';
  label: string;
  met: boolean;
};

export function getPasswordRequirements(password: string): PasswordRequirement[] {
  return [
    { key: 'length', label: 'მინიმუმ 8 სიმბოლო', met: password.length >= 8 },
    { key: 'uppercase', label: 'მინიმუმ 1 დიდი ასო (A–Z)', met: /[A-Z]/.test(password) },
    { key: 'number', label: 'მინიმუმ 1 ციფრი', met: /[0-9]/.test(password) },
    {
      key: 'symbol',
      label: 'მინიმუმ 1 სპეციალური სიმბოლო (!@#$...)',
      met: /[^A-Za-z0-9\s\u10A0-\u10FF]/.test(password),
    },
  ];
}

const strongPasswordSchema = z
  .string()
  .min(8, 'პაროლი უნდა შეიცავდეს მინიმუმ 8 სიმბოლოს')
  .regex(/[A-Z]/, 'პაროლი უნდა შეიცავდეს მინიმუმ 1 დიდ ასოს')
  .regex(/[0-9]/, 'პაროლი უნდა შეიცავდეს მინიმუმ 1 ციფრს')
  .regex(/[^A-Za-z0-9\s\u10A0-\u10FF]/, 'პაროლი უნდა შეიცავდეს მინიმუმ 1 სპეციალურ სიმბოლოს');

export const loginSchema = z.object({
  email: z.string().trim().email('შეიყვანეთ სწორი ელფოსტა'),
  password: z.string().min(1, 'შეიყვანეთ პაროლი'),
});

export const registrationSchema = z
  .object({
    firstName: z.string().trim().min(2, 'სახელი უნდა შეიცავდეს მინიმუმ 2 სიმბოლოს'),
    lastName: z.string().trim().min(2, 'გვარი უნდა შეიცავდეს მინიმუმ 2 სიმბოლოს'),
    email: z.string().trim().email('შეიყვანეთ სწორი ელფოსტა'),
    password: strongPasswordSchema,
    passwordConfirmation: z.string(),
  })
  .refine((values) => values.password === values.passwordConfirmation, {
    message: 'პაროლები ერთმანეთს არ ემთხვევა',
    path: ['passwordConfirmation'],
  });

export const recoverySchema = z.object({
  email: z.string().trim().email('შეიყვანეთ სწორი ელფოსტა'),
});

export const passwordResetSchema = z
  .object({
    password: strongPasswordSchema,
    passwordConfirmation: z.string(),
  })
  .refine((values) => values.password === values.passwordConfirmation, {
    message: 'პაროლები ერთმანეთს არ ემთხვევა',
    path: ['passwordConfirmation'],
  });

export function getAuthenticatedHomeRoute(): string {
  return '/';
}

export function isSafeRedirectPath(path: unknown): path is string {
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//');
}

export function getPasswordResetDestination(
  role: 'administrator' | 'participant' | null,
  completed: boolean,
): '/admin' | '/profile' | '/registration' {
  if (role === 'administrator') return '/admin';
  return completed && role === 'participant' ? '/profile' : '/registration';
}
