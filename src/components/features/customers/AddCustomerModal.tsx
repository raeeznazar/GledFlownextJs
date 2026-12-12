"use client";

import { useState } from "react";
import { Drawer } from "@/components/ui/Drawer";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/phone-input";
import { isValidPhone } from "@/lib/phone";
import { Label } from "@/components/ui/Label";
import {
  CUSTOMER_NOTES_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  isValidEmail,
  sanitizeFreeText,
} from "@/lib/text-input";
import { useCreateCustomer } from "@/hooks/use-customers";

export function AddCustomerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string; email?: string }>({});

  const createCustomer = useCreateCustomer();

  const reset = () => {
    setName("");
    setPhone("");
    setEmail("");
    setNotes("");
    setErrors({});
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = () => {
    const nextErrors: typeof errors = {};
    if (!name.trim()) nextErrors.name = "Name is required";
    if (!isValidPhone(phone)) nextErrors.phone = "Enter a valid phone number";
    if (email && !isValidEmail(email)) nextErrors.email = "Enter a valid email address";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    createCustomer.mutate(
      { name, phone, email: email || undefined, notes: notes.trim() || undefined },
      { onSuccess: handleClose }
    );
  };

  return (
    <Drawer
      open={open}
      onClose={handleClose}
      title="New Customer"
      footer={
        <>
          <Button variant="outline" className="flex-1" onClick={handleClose}>
            Cancel
          </Button>
          <Button className="flex-1" loading={createCustomer.isPending} onClick={handleSubmit}>
            Save Customer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="customer-name">Name</Label>
          <Input
            id="customer-name"
            placeholder="e.g. ABC Traders"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="customer-phone">Phone</Label>
          <PhoneInput
            id="customer-phone"
            placeholder="00000 00000"
            value={phone}
            onChange={(value) => {
              setPhone(value);
              setErrors((current) => ({ ...current, phone: undefined }));
            }}
            error={errors.phone}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="customer-email">
            Email <span className="text-ink-faint">(optional)</span>
          </Label>
          <Input
            id="customer-email"
            type="email"
            placeholder="name@business.com"
            value={email}
            maxLength={EMAIL_MAX_LENGTH}
            autoComplete="off"
            onChange={(e) => {
              setEmail(e.target.value.replace(/\s/g, ""));
              setErrors((current) => ({ ...current, email: undefined }));
            }}
            onBlur={() => {
              if (email && !isValidEmail(email)) {
                setErrors((current) => ({ ...current, email: "Enter a valid email address" }));
              }
            }}
            error={errors.email}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="customer-notes">
            Notes <span className="text-ink-faint">(optional)</span>
          </Label>
          <textarea
            id="customer-notes"
            value={notes}
            onChange={(e) => setNotes(sanitizeFreeText(e.target.value, CUSTOMER_NOTES_MAX_LENGTH))}
            maxLength={CUSTOMER_NOTES_MAX_LENGTH}
            rows={4}
            placeholder="e.g. usually orders on credit, settles monthly"
            className="w-full resize-none rounded-[var(--radius-sm)] border border-border bg-input p-3 text-body text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20"
          />
          <p className="text-right text-xs text-ink-faint">
            {notes.length}/{CUSTOMER_NOTES_MAX_LENGTH}
          </p>
        </div>
      </div>
    </Drawer>
  );
}
