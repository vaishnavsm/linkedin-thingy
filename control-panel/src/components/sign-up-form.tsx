"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState, useTransition } from "react";
import { authClient } from "@/lib/auth-client";

export function SignUpForm() {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [formState, setFormState] = useState({
    name: "",
    email: "",
    username: "",
    password: "",
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    startTransition(async () => {
      const response = await authClient.signUp.email({
        name: formState.name,
        email: formState.email,
        username: formState.username,
        password: formState.password,
      });

      if (response.error) {
        setErrorMessage(response.error.message ?? "Unable to create the account.");
        return;
      }

      setSuccessMessage("Account created. Redirecting to the dashboard...");
      router.push("/dashboard");
      router.refresh();
    });
  };

  return (
    <>
      <div>
        <p className="eyebrow">New account</p>
        <h2 className="card-title">Credentials</h2>
      </div>

      {errorMessage ? <div className="error-banner">{errorMessage}</div> : null}
      {successMessage ? <div className="success-banner">{successMessage}</div> : null}

      <form className="auth-form" onSubmit={handleSubmit}>
        <div className="form-row">
          <label htmlFor="name">Name</label>
          <input
            id="name"
            autoComplete="name"
            placeholder="Ada Lovelace"
            required
            value={formState.name}
            onChange={(event) =>
              setFormState((current) => ({
                ...current,
                name: event.target.value,
              }))
            }
          />
        </div>

        <div className="form-row">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            autoComplete="email"
            placeholder="ada@example.com"
            required
            type="email"
            value={formState.email}
            onChange={(event) =>
              setFormState((current) => ({
                ...current,
                email: event.target.value,
              }))
            }
          />
        </div>

        <div className="form-row">
          <label htmlFor="username">Username</label>
          <input
            id="username"
            autoComplete="username"
            placeholder="adalabs"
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
            autoComplete="new-password"
            placeholder="At least 8 characters"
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

        <button className="button-primary" disabled={pending} type="submit">
          {pending ? "Creating..." : "Create"}
        </button>
      </form>
    </>
  );
}
