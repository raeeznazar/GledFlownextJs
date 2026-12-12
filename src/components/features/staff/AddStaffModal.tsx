'use client';

import { useState } from 'react';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PhoneInput } from '@/components/ui/phone-input';
import { Select } from '@/components/ui/Select';
import { Label } from '@/components/ui/Label';
import { useCreateStaffMember, useRoles } from '@/hooks/use-staff';
import { STAFF_MAX_NAME_LENGTH, emailError } from '@/lib/staff-validation';
import { passwordError, validateStaffForm, type IFormErrors } from './staff-form';

export function AddStaffModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleId, setRoleId] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [errors, setErrors] = useState<IFormErrors>({});
  const createStaff = useCreateStaffMember();
  const { data: roles = [] } = useRoles();

  const roleOptions = roles.map(role => ({ value: role.id, label: role.name }));
  // Until the user picks one, the form shows (and submits) the first active role.
  const selectedRoleId = roleId || roleOptions[0]?.value || '';

  const reset = () => {
    setName('');
    setEmail('');
    setPhone('');
    setRoleId('');
    setTemporaryPassword('');
    setErrors({});
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = () => {
    const nextErrors = validateStaffForm({
      name,
      email,
      phone,
      roleId: selectedRoleId,
      temporaryPassword,
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      return;
    }

    createStaff.mutate(
      {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        roleId: selectedRoleId,
        temporaryPassword,
      },
      { onSuccess: handleClose },
    );
  };

  return (
    <Drawer
      open={open}
      onClose={handleClose}
      title="Add Staff"
      footer={
        <>
          <Button variant="outline" className="flex-1" onClick={handleClose}>
            Cancel
          </Button>
          <Button className="flex-1" loading={createStaff.isPending} onClick={handleSubmit}>
            Add Staff
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="staff-name">Full name</Label>
          <Input
            id="staff-name"
            placeholder="e.g. Rahul Varma"
            value={name}
            maxLength={STAFF_MAX_NAME_LENGTH}
            onChange={e => {
              setName(e.target.value);
              setErrors(current => ({ ...current, name: undefined }));
            }}
            error={errors.name}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="staff-email">Email</Label>
          <Input
            id="staff-email"
            type="email"
            placeholder="rahul@gledflow.app"
            value={email}
            onChange={e => {
              setEmail(e.target.value);
              setErrors(current => ({ ...current, email: emailError(e.target.value) ?? undefined }));
            }}
            error={errors.email}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="staff-phone">
            Phone <span className="text-ink-faint">(optional)</span>
          </Label>
          <PhoneInput
            id="staff-phone"
            placeholder="00000 00000"
            value={phone}
            onChange={value => {
              setPhone(value);
              setErrors(current => ({ ...current, phone: undefined }));
            }}
            error={errors.phone}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="staff-role">Role</Label>
          <Select
            id="staff-role"
            value={selectedRoleId}
            onChange={e => {
              setRoleId(e.target.value);
              setErrors(current => ({ ...current, roleId: undefined }));
            }}
            options={roleOptions}
          />
          <p className="text-caption text-ink-muted">
            The role sets the default permissions; you can fine-tune them from Permissions
            afterward.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="staff-password">Temporary password</Label>
          <Input
            id="staff-password"
            type="password"
            autoComplete="new-password"
            value={temporaryPassword}
            onChange={e => {
              setTemporaryPassword(e.target.value);
              setErrors(current => ({
                ...current,
                temporaryPassword: passwordError(e.target.value) ?? undefined,
              }));
            }}
            error={errors.temporaryPassword}
          />
          <p className="text-caption text-ink-muted">
            Share it with them securely; they are asked to change it at first sign-in.
          </p>
        </div>
      </div>
    </Drawer>
  );
}
