"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState, useTransition } from "react";
import { authClient } from "@/lib/auth-client";

type SignInFormProps = {
  googleEnabled: boolean;
};

export function SignInForm({ googleEnabled }: SignInFormProps) {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [formState, setFormState] = useState({
    username: "",
    password: "",
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    startTransition(async () => {
      const response = await authClient.signIn.username({
        username: formState.username,
        password: formState.password,
      });

      if (response.error) {
        setErrorMessage(response.error.message ?? "Unable to sign in.");
        return;
      }

      router.push("/dashboard");
      router.refresh();
    });
  };

  const handleGoogle = () => {
    setErrorMessage(null);

    startTransition(async () => {
      const response = await authClient.signIn.social({
        provider: "google",
        callbackURL: "/dashboard",
      });

      if (response.error) {
        setErrorMessage(response.error.message ?? "Unable to start Google sign-in.");
      }
    });
  };

  return (
    <>
      <div>
        <p className="eyebrow">Credentials</p>
        <h2 className="card-title">Username and password</h2>
      </div>

      {errorMessage ? <div className="error-banner">{errorMessage}</div> : null}

      <form className="auth-form" onSubmit={handleSubmit}>
        <div className="form-row">
          <label htmlFor="username">Username</label>
          <input
            id="username"
            autoComplete="username"
            placeholder="demo-user"
            required
            value={formState.username}
            onChange={(event) =>
              setFormState((current) => ({
                ...current,
                username: event.target.value,
              }))
            }
          />
        </div>

        <div className="form-row">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            required
            value={formState.password}
            onChange={(event) =>
              setFormState((current) => ({
                ...current,
                password: event.target.value,
              }))
            }
          />
        </div>

        <div className="inline-actions">
          <button className="button-primary" disabled={pending} type="submit">
            {pending ? "Signing in..." : "Sign in"}
          </button>
          {googleEnabled ? (
            <button
              className="button-secondary"
              disabled={pending}
              onClick={handleGoogle}
              type="button"
            >
              Google
            </button>
          ) : null}
        </div>
      </form>
    </>
  );
}
