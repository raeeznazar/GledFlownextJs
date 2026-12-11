"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import Image from "next/image";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/Input";
import { Checkbox } from "@/components/ui/Checkbox";
import { Button } from "@/components/ui/Button";
import { Label } from "@/components/ui/Label";
import { LoginSlider } from "@/components/auth/LoginSlider";
import { useToast } from "@/components/ui/toast";
import { useAuthStore } from "@/stores/auth-store";
import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type { ApiResponse } from "@/types";

const loginSchema = z.object({
  email: z.string().min(1, "Email or username is required").email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  remember: z.boolean().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

interface LoginResponse {
  token: string;
  user: { id: string; name: string; email: string; role: "admin" | "staff" | "ceo" };
}

export default function LoginPage() {
  const router = useRouter();
  const { show } = useToast();
  const login = useAuthStore((s) => s.login);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", remember: true },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitting(true);
    try {
      const { data } = await api.post<ApiResponse<LoginResponse>>(endpoints.login, {
        email: values.email,
        password: values.password,
      });
      login(data.data.user);
      show({ tone: "success", title: `Welcome back, ${data.data.user.name.split(" ")[0]}` });
      router.push("/dashboard");
    } catch (error) {
      show({
        tone: "danger",
        title: "Login failed",
        description: error instanceof Error ? error.message : "Invalid email or password",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full bg-surface-0">
      {/* Form panel */}
      <div className="flex min-h-screen w-full flex-1 justify-center px-6 py-8 sm:px-12">
        <div className="flex w-full max-w-[400px] flex-col">
          <main className="flex flex-1 items-center py-10">
            <form
              onSubmit={handleSubmit(onSubmit)}
              noValidate
              className="flex w-full flex-col gap-8"
            >
              <div className="flex flex-col gap-2">
                <Image
                  src="/login/sthiratha-logo.png"
                  alt="Sthiratha"
                  width={1200}
                  height={530}
                  priority
                  className="h-20 w-auto self-center dark:rounded-md dark:bg-white dark:px-2"
                />
                <h1 className="text-[34px] font-bold leading-[42px] tracking-tight text-ink">
                  Sign in to GledFlow
                </h1>
              </div>

              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="email">Email address</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="username"
                    placeholder="you@yourbusiness.com"
                    className="h-12 rounded-xl bg-surface-100/60 px-4"
                    error={errors.email?.message}
                    {...register("email")}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    <button
                      type="button"
                      className="text-body-sm font-medium text-brand hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="h-12 rounded-xl bg-surface-100/60 px-4"
                    error={errors.password?.message}
                    rightIcon={
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="pointer-events-auto flex items-center rounded-[var(--radius-sm)] text-ink-muted hover:text-ink"
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    }
                    {...register("password")}
                  />
                </div>

                <Checkbox label="Keep me signed in" {...register("remember")} />
              </div>

              <div className="flex flex-col gap-5">
                <Button
                  type="submit"
                  size="lg"
                  loading={submitting}
                  className="h-12 w-full justify-center rounded-xl text-[15px] shadow-sm hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:shadow-sm"
                >
                  Sign in to GledFlow
                </Button>

                <p className="text-center text-body-sm text-ink-muted">
                  {"Don't have an account? "}
                  <span className="font-semibold text-ink">Contact your admin</span>
                </p>
              </div>
            </form>
          </main>

          <footer className="text-caption text-ink-faint">GledFlow Software by Sthiratha</footer>
        </div>
      </div>

      {/* Image slider panel */}
      <div className="hidden w-[48%] max-w-[780px] shrink-0 p-4 lg:block">
        <LoginSlider />
      </div>
    </div>
  );
}
