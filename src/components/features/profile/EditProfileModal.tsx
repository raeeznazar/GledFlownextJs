"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { PhoneInput } from "@/components/ui/phone-input";
import { useUpdateProfile } from "@/hooks/use-profile";
import { isValidPhone } from "@/lib/phone";
import type { UpdateProfileInput } from "@/services/auth-service";
import { ApiRequestError } from "@/services/api/api-error";
import type { AuthSessionUser } from "@/types";

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

interface EditProfileModalProps {
  user: AuthSessionUser;
  onClose: () => void;
}

/**
 * Edit your own email and phone. Mount it only while editing so the fields start from the
 * current values. A blank value clears it, but an account must keep an email or a username.
 */
export function EditProfileModal({ user, onClose }: EditProfileModalProps) {
  const [email, setEmail] = useState(user.email ?? "");
  const [phone, setPhone] = useState(user.phone ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; phone?: string; password?: string }>({});
  const updateProfile = useUpdateProfile();

  const handleSubmit = () => {
    const nextEmail = email.trim().toLowerCase();
    const nextPhone = phone.trim();
    const next: { email?: string; phone?: string; password?: string } = {};
    const emailChanged = nextEmail !== (user.email ?? "");
    if (nextEmail && !EMAIL_PATTERN.test(nextEmail)) next.email = "Enter a valid email";
    if (!nextEmail && !user.username) next.email = "An email is required when you have no username";
    if (nextPhone && !isValidPhone(nextPhone)) next.phone = "Enter a valid phone number";
    if (emailChanged && !currentPassword) next.password = "Enter your current password";
    setErrors(next);
    if (next.email || next.phone || next.password) return;

    const changes: UpdateProfileInput = {};
    if (emailChanged) {
      changes.email = nextEmail || null;
      changes.currentPassword = currentPassword;
    }
    if (nextPhone !== (user.phone ?? "")) changes.phone = nextPhone || null;
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    updateProfile.mutate(changes, {
      onSuccess: onClose,
      onError: (error) => {
        if (error instanceof ApiRequestError && error.fieldErrors?.currentPassword) {
          setErrors({ password: "Current password is incorrect" });
        }
      },
    });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title="Edit Profile"
      footer={
        <>
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button className="flex-1" loading={updateProfile.isPending} onClick={handleSubmit}>
            Save Changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-profile-email">Email</Label>
          <Input
            id="edit-profile-email"
            type="email"
            autoComplete="email"
            value={email}
            error={errors.email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        {email.trim().toLowerCase() !== (user.email ?? "") && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-profile-password">Current password</Label>
            <Input
              id="edit-profile-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              error={errors.password}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <p className="text-caption text-ink-muted">
              Changing your login email requires your current password.
            </p>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-profile-phone">
            Phone <span className="text-ink-faint">(optional)</span>
          </Label>
          <PhoneInput
            id="edit-profile-phone"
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
