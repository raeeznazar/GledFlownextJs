import { describe, expect, it } from 'vitest';
import { validateStaffForm } from './staff-form';

const valid = {
  name: 'Asha Rao',
  email: 'asha@example.com',
  roleId: 'r1',
  temporaryPassword: 'Passw0rd!x',
};

describe('validateStaffForm', () => {
  it('accepts a complete form', () => {
    expect(validateStaffForm(valid)).toEqual({});
  });

  it('reports each invalid field', () => {
    const errors = validateStaffForm({
      name: ' a ',
      email: 'nope',
      roleId: '',
      temporaryPassword: 'short',
    });
    expect(Object.keys(errors).sort()).toEqual(['email', 'name', 'roleId', 'temporaryPassword']);
  });

  it('requires a letter and a digit in the password', () => {
    expect(
      validateStaffForm({ ...valid, temporaryPassword: 'abcdefghij' }).temporaryPassword,
    ).toBeDefined();
    expect(
      validateStaffForm({ ...valid, temporaryPassword: '1234567890' }).temporaryPassword,
    ).toBeDefined();
  });

  it('validates an optional phone number', () => {
    expect(validateStaffForm({ ...valid, phone: '' })).toEqual({});
    expect(validateStaffForm({ ...valid, phone: '123' }).phone).toBeDefined();
    expect(validateStaffForm({ ...valid, phone: '+919847011111' }).phone).toBeUndefined();
  });

  it('rejects a password longer than the API allows', () => {
    expect(
      validateStaffForm({ ...valid, temporaryPassword: 'a1'.repeat(65) }).temporaryPassword,
    ).toBeDefined();
  });
});
