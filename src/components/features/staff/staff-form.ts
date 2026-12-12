import { isValidPhone } from '@/lib/phone';
import { emailError, fullNameError } from '@/lib/staff-validation';

const MIN_PASSWORD_LENGTH = 8;
/** Matches the API's password limit. */
const MAX_PASSWORD_LENGTH = 128;
const hasLetterAndDigit = (value: string): boolean => /[A-Za-z]/.test(value) && /\d/.test(value);

export interface IFormErrors {
  name?: string;
  email?: string;
  phone?: string;
  roleId?: string;
  temporaryPassword?: string;
}

/** A message for a weak temporary password, or `null` when it meets the policy. */
export function passwordError(value: string): string | null {
  if (value.length > MAX_PASSWORD_LENGTH) {
    return `At most ${MAX_PASSWORD_LENGTH} characters`;
  }
  return value.length < MIN_PASSWORD_LENGTH || !hasLetterAndDigit(value)
    ? `At least ${MIN_PASSWORD_LENGTH} characters with a letter and a digit`
    : null;
}

export function validateStaffForm(values: {
  name: string;
  email: string;
  phone?: string;
  roleId: string;
  temporaryPassword: string;
}): IFormErrors {
  const errors: IFormErrors = {};
  const nameProblem = fullNameError(values.name);
  if (nameProblem) {
    errors.name = nameProblem;
  }
  // Email is required when adding staff, so a blank one fails here too.
  const emailProblem = values.email.trim() === '' ? 'Enter an email' : emailError(values.email);
  if (emailProblem) {
    errors.email = emailProblem;
  }
  const phone = values.phone?.trim();
  if (phone && !isValidPhone(phone)) {
    errors.phone = 'Enter a valid phone number';
  }
  if (!values.roleId) {
    errors.roleId = 'Choose a role';
  }
  const passwordProblem = passwordError(values.temporaryPassword);
  if (passwordProblem) {
    errors.temporaryPassword = passwordProblem;
  }
  return errors;
}
