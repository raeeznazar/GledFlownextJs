"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Label } from "@/components/ui/Label";
import { useToast } from "@/components/ui/toast";
import { useChangePassword } from "@/hooks/use-profile";
import { ApiRequestError } from "@/services/api/api-error";

const MIN_LENGTH = 8;
const MAX_LENGTH = 128;

interface FieldErrors {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

const SERVER_MESSAGES: Record<string, string> = {
  INCORRECT: "Current password is incorrect",
  TOO_WEAK: `Use ${MIN_LENGTH}-${MAX_LENGTH} characters with at least one letter and one number`,
  SAME_AS_CURRENT: "New password must be different from the current one",
};

function validate(current: string, next: string, confirm: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!current) errors.currentPassword = "Enter your current password";
  if (next.length < MIN_LENGTH || next.length > MAX_LENGTH || !/[A-Za-z]/.test(next) || !/\d/.test(next)) {
    errors.newPassword = SERVER_MESSAGES.TOO_WEAK;
  } else if (next === current) {
    errors.newPassword = SERVER_MESSAGES.SAME_AS_CURRENT;
  }
  if (confirm !== next) errors.confirmPassword = "Passwords do not match";
  return errors;
}

/** Change your own password: the current one is required, and other sessions are signed out. */
export function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const changePassword = useChangePassword();
  const { show } = useToast();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = validate(currentPassword, newPassword, confirmPassword);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    changePassword.mutate(
      { currentPassword, newPassword },
      {
        onSuccess: () => {
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
        },
        onError: (error) => {
          const fields = error instanceof ApiRequestError ? error.fieldErrors : undefined;
          const message = (key: string) => SERVER_MESSAGES[fields?.[key]?.[0] ?? ""];
          const mapped: FieldErrors = {
            currentPassword: message("currentPassword"),
            newPassword: message("newPassword"),
          };
          if (mapped.currentPassword || mapped.newPassword) {
            setErrors(mapped);
          } else {
            show({ tone: "danger", title: "Could not change password", description: error.message });
          }
        },
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change password</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="flex max-w-md flex-col gap-5" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="current-password">Current password</Label>
            <PasswordInput
              id="current-password"
              autoComplete="current-password"
              value={currentPassword}
              error={errors.currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-password">New password</Label>
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              value={newPassword}
              error={errors.newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="confirm-password">Confirm new password</Label>
            <PasswordInput
              id="confirm-password"
              autoComplete="new-password"
              value={confirmPassword}
              error={errors.confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          <Button type="submit" className="self-start" loading={changePassword.isPending}>
            Update password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
