"use client";

import { useState } from "react";
import { Drawer } from "@/components/ui/Drawer";
import { Button } from "@/components/ui/Button";
import { PhoneInput } from "@/components/ui/phone-input";
import { MAX_COMPANY_LENGTH } from "@/lib/customers/constants";
import { isValidPhone } from "@/lib/phone";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { useUpdateCustomer } from "@/hooks/use-customers";
import type { Customer } from "@/types";


interface EditCustomerModalProps {
  customer: Customer;
  onClose: () => void;
}

/**
 * Edits a customer's phone, email and company. Mount it only while editing: the fields start from the
 * customer's current values each time, and only the fields that changed are sent.
 */
export function EditCustomerModal({ customer, onClose }: EditCustomerModalProps) {
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [email, setEmail] = useState(customer.email ?? "");
  const [company, setCompany] = useState(customer.company ?? "");
  const [phoneError, setPhoneError] = useState("");

  const updateCustomer = useUpdateCustomer();

  const handleSubmit = () => {
    const nextPhone = phone.trim();
    const nextEmail = email.trim();
    const nextCompany = company.trim();
    if (!isValidPhone(nextPhone)) {
      setPhoneError("Enter a valid phone number");
      return;
    }

    const changes: { phone?: string; email?: string; company?: string } = {};
    if (nextPhone !== (customer.phone ?? "")) changes.phone = nextPhone;
    // An empty email clears it (the API stores a blank value as none).
    if (nextEmail !== (customer.email ?? "")) changes.email = nextEmail;
    if (nextCompany !== (customer.company ?? "")) changes.company = nextCompany;
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }

    updateCustomer.mutate({ id: customer.id, input: changes }, { onSuccess: onClose });
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title="Edit Customer"
      footer={
        <>
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button className="flex-1" loading={updateCustomer.isPending} onClick={handleSubmit}>
            Save Changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-customer-phone">Phone</Label>
          <PhoneInput
            id="edit-customer-phone"
            placeholder="00000 00000"
            value={phone}
            onChange={(value) => {
              setPhone(value);
              setPhoneError("");
            }}
            error={phoneError}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-customer-email">
            Email <span className="text-ink-faint">(optional)</span>
          </Label>
          <Input
            id="edit-customer-email"
            type="email"
            placeholder="name@business.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-customer-company">
            Company <span className="text-ink-faint">(optional)</span>
          </Label>
          <Input
            id="edit-customer-company"
            placeholder="Company name"
            maxLength={MAX_COMPANY_LENGTH}
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
        </div>
      </div>
    </Drawer>
  );
}
