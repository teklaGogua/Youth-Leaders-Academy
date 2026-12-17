import { z } from 'zod';

const requiredText = (label: string, minimum = 2) =>
  z.string().trim().min(minimum, label).max(1000, 'ტექსტი ძალიან გრძელია');

export const personalInformationSchema = z.object({
  firstName: requiredText('შეიყვანეთ სახელი'),
  lastName: requiredText('შეიყვანეთ გვარი'),
  age: z.coerce
    .number()
    .int('ასაკი უნდა იყოს მთელი რიცხვი')
    .min(1, 'შეიყვანეთ სწორი ასაკი')
    .max(100),
  biography: z.string().trim().min(10, 'ბიოგრაფია უნდა შეიცავდეს მინიმუმ 10 სიმბოლოს').max(1500),
});

export const GRADE_OPTIONS = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
] as const;

export function normalizeGeorgianPhone(value: string): string {
  const compact = value.trim().replace(/[\s-]+/g, '');
  if (!compact) return '';
  if (compact.startsWith('+995')) return compact;
  if (compact.startsWith('995') && compact.length === 12) return '+' + compact;
  return '+995' + compact;
}

export function stripGeorgianPhonePrefix(value: string): string {
  const compact = value.trim().replace(/[\s-]+/g, '');
  if (compact.startsWith('+995')) return compact.slice(4);
  if (compact.startsWith('995') && compact.length === 12) return compact.slice(3);
  return compact;
}

export const educationSchema = z.object({
  school: requiredText('შეიყვანეთ სკოლის დასახელება'),
  grade: z
    .string()
    .trim()
    .regex(/^(?:[1-9]|1[0-2])$/, 'აირჩიეთ კლასი (1–12)'),
  teacherName: requiredText('შეიყვანეთ მასწავლებლის სახელი', 2),
});

export const guardianSchema = z.object({
  guardianFullName: requiredText('შეიყვანეთ მშობლის/მეურვის სრული სახელი', 3),
  guardianPhone: z
    .string()
    .trim()
    .refine(
      (value) => /^\+9955\d{8}$/.test(normalizeGeorgianPhone(value)),
      'შეიყვანეთ 9-ნიშნა მობილურის ნომერი (5XX XXX XXX)',
    ),
  guardianEmail: z.string().trim().email('შეიყვანეთ სწორი ელფოსტა'),
});

export const legalAgreementsSchema = z.object({
  termsAccepted: z.literal(true, { error: 'თანხმობა აუცილებელია' }),
  privacyAccepted: z.literal(true, { error: 'თანხმობა აუცილებელია' }),
});

export type RegistrationFormValues = {
  firstName: string;
  lastName: string;
  age: string;
  biography: string;
  school: string;
  grade: string;
  teacherName: string;
  guardianFullName: string;
  guardianPhone: string;
  guardianEmail: string;
  termsAccepted: boolean;
  privacyAccepted: boolean;
};

export const emptyRegistrationForm: RegistrationFormValues = {
  firstName: '',
  lastName: '',
  age: '',
  biography: '',
  school: '',
  grade: '',
  teacherName: '',
  guardianFullName: '',
  guardianPhone: '',
  guardianEmail: '',
  termsAccepted: false,
  privacyAccepted: false,
};
