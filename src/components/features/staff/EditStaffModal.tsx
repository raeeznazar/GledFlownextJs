"use client";

import { useState } from "react";
import { Drawer } from "@/components/ui/Drawer";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { PhoneInput } from "@/components/ui/phone-input";
import { isValidPhone } from "@/lib/phone";
import { STAFF_MAX_USERNAME_LENGTH, emailError, usernameError } from "@/lib/staff-validation";
import { useUpdateStaffMember } from "@/hooks/use-staff";
import type { StaffDetail } from "@/types";

interface EditStaffModalProps {
  member: StaffDetail;
  onClose: () => void;
}

/**
 * Admin edit of a user's email, username and phone. Mount it only while editing so the fields start
 * from the current values; only changed fields are sent, and a blank one clears the value
 * (the API requires at least one of the two to remain).
 */
export function EditStaffModal({ member, onClose }: EditStaffModalProps) {
  const [email, setEmail] = useState(member.email ?? "");
  const [username, setUsername] = useState(member.username ?? "");
  const [phone, setPhone] = useState(member.phone ?? "");
  const [errors, setErrors] = useState<{ email?: string; username?: string; phone?: string }>({});
  const updateStaff = useUpdateStaffMember();

  const handleSubmit = () => {
    const nextEmail = email.trim().toLowerCase();
    const nextUsername = username.trim().toLowerCase();
    const nextPhone = phone.trim();
    const next: { email?: string; username?: string; phone?: string } = {};
    if (nextPhone && !isValidPhone(nextPhone)) next.phone = "Enter a valid phone number";
    const emailProblem = emailError(nextEmail);
    if (emailProblem) next.email = emailProblem;
    const usernameProblem = usernameError(nextUsername);
    if (usernameProblem) next.username = usernameProblem;
    if (!nextEmail && !nextUsername) {
      next.email = "Provide an email or a username";
      next.username = "Provide an email or a username";
    }
    setErrors(next);
    if (next.email || next.username || next.phone) return;

    const changes: { email?: string | null; username?: string | null; phone?: string | null } = {};
    if (nextEmail !== (member.email ?? "")) changes.email = nextEmail || null;
    if (nextUsername !== (member.username ?? "")) changes.username = nextUsername || null;
    if (nextPhone !== (member.phone ?? "")) changes.phone = nextPhone || null;
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    updateStaff.mutate({ id: member.id, input: changes }, { onSuccess: onClose });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title="Edit Staff"
      footer={
        <>
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button className="flex-1" loading={updateStaff.isPending} onClick={handleSubmit}>
            Save Changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-staff-username">Username</Label>
          <Input
            id="edit-staff-username"
            autoComplete="off"
            value={username}
            maxLength={STAFF_MAX_USERNAME_LENGTH}
            error={errors.username}
            onChange={(e) => {
              setUsername(e.target.value);
              setErrors((current) => ({ ...current, username: usernameError(e.target.value) ?? undefined }));
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-staff-email">Email</Label>
          <Input
            id="edit-staff-email"
            type="email"
            autoComplete="off"
            value={email}
            error={errors.email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErrors((current) => ({ ...current, email: emailError(e.target.value) ?? undefined }));
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-staff-phone">
            Phone <span className="text-ink-faint">(optional)</span>
          </Label>
          <PhoneInput
            id="edit-staff-phone"
            placeholder="00000 00000"
            value={phone}
            onChange={(value) => {
              setPhone(value);
              setErrors((current) => ({ ...current, phone: undefined }));
            }}
            error={errors.phone}
          />
        </div>
      </div>
    </Drawer>
  );
}
