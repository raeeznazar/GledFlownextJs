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
import { safeNextPath } from "@/lib/auth/safe-next-path";
import { useAuthStore } from "@/stores/auth-store";
import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type { ApiResponse, AuthSessionResponse } from "@/types";

const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Enter your email or username"),
  password: z.string().min(1, "Enter your password"),
  rememberMe: z.boolean().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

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
    defaultValues: { identifier: "", password: "", rememberMe: true },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitting(true);
    try {
      const { data } = await api.post<ApiResponse<AuthSessionResponse>>(endpoints.login, {
        identifier: values.identifier,
        password: values.password,
        rememberMe: Boolean(values.rememberMe),
      });
      login(data.data);
      show({ tone: "success", title: `Welcome back, ${data.data.me.user.name.split(" ")[0]}` });
      router.push(safeNextPath(new URLSearchParams(window.location.search).get("next")));
    } catch (error) {
      show({
        tone: "danger",
        title: "Login failed",
        description: error instanceof Error ? error.message : "Invalid identifier or password",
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
              <div className="flex flex-col gap-6">
                <Image
                  src="/login/sthiratha-logo.png"
                  alt="Sthiratha"
                  width={1600}
                  height={630}
                  priority
<<<<<<< Updated upstream
                  className="h-18 w-auto self-start dark:rounded-md dark:bg-white dark:px-2"
=======
                  className="h-12 w-auto self-start dark:rounded-md dark:bg-white dark:px-2"
>>>>>>> Stashed changes
                />
                <div className="flex flex-col gap-2">
                  <h1 className="text-[32px] font-semibold leading-10 tracking-tight text-ink">
                    Welcome back
                  </h1>
                  <p className="text-body text-ink-muted">
                    Sign in to GledFlow to manage transactions, customers and reports.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="identifier">Email or username</Label>
                  <Input
                    id="identifier"
                    type="text"
                    autoComplete="username"
                    placeholder="you@yourbusiness.com or username"
                    className="h-12 rounded-xl bg-surface-100/60 px-4"
                    error={errors.identifier?.message}
                    {...register("identifier")}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="password">Password</Label>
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

                <Checkbox label="Keep me signed in" {...register("rememberMe")} />
              </div>

              <div className="flex flex-col gap-5">
                <Button
                  type="submit"
                  size="lg"
                  loading={submitting}
                  className="h-12 w-full justify-center rounded-xl text-[15px] shadow-sm transition-[transform,box-shadow] duration-150 hover:-translate-y-px hover:shadow-md active:translate-y-0 active:scale-[0.99] active:shadow-sm"
                >
                  Sign in
                </Button>

                <p className="text-center text-body-sm text-ink-muted">
                  {"Don't have an account? "}
                  <span className="font-semibold text-ink">Contact your admin</span>
                </p>
              </div>
            </form>
          </main>

          <footer className="text-caption text-ink-faint">
            GledFlow Software by Sthiratha</footer>
        </div>
      </div>

      {/* Image slider panel */}
      <div className="hidden w-[48%] max-w-[780px] shrink-0 p-4 lg:block">
        <LoginSlider />
      </div>
    </div>
  );
}
