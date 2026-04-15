import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { bearer, username } from "better-auth/plugins";
import { getExtensionTrustedOrigins, getServerEnv, isGoogleAuthEnabled } from "./env";
import { prisma } from "./prisma";

const env = getServerEnv();

export const auth = betterAuth({
  secret: env.betterAuthSecret,
  baseURL: env.betterAuthUrl,
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
  },
  socialProviders: isGoogleAuthEnabled()
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID as string,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
        },
      }
    : undefined,
  trustedOrigins: Array.from(new Set([env.betterAuthUrl, ...getExtensionTrustedOrigins()])),
  plugins: [username(), bearer()],
});
