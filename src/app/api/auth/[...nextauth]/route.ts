import NextAuth, { NextAuthOptions } from "next-auth"
import GoogleProvider from "next-auth/providers/google"
import CredentialsProvider from "next-auth/providers/credentials"
import {
    DEV_BYPASS_PROVIDER_ID,
    devBypassEmail,
    isDevAuthBypassEnabled,
    isLoopbackHost,
} from "@/lib/devAuthBypass"

// Passwordless login for local development only; see src/lib/devAuthBypass.ts.
// The provider is not even registered unless the bypass is enabled.
const devBypassProviders = isDevAuthBypassEnabled()
    ? [
          CredentialsProvider({
              id: DEV_BYPASS_PROVIDER_ID,
              name: "Local dev login",
              credentials: {},
              async authorize(_credentials, req) {
                  if (!isDevAuthBypassEnabled() || !isLoopbackHost(req?.headers?.host)) return null
                  return { id: "local-dev", name: "Local Dev", email: devBypassEmail() }
              },
          }),
      ]
    : []

export const authOptions: NextAuthOptions = {
    providers: [
        GoogleProvider({
            clientId: process.env.GOOGLE_ID!,
            clientSecret: process.env.GOOGLE_SECRET!,
        }),
        ...devBypassProviders,
    ],
    callbacks: {
        async signIn({ account, profile }) {
            if (account?.provider === "google") {
                return profile?.email === "victoryoong570@gmail.com"
            }
            if (account?.provider === DEV_BYPASS_PROVIDER_ID) {
                return isDevAuthBypassEnabled()
            }
            return false
        },
    },
}

const handler = NextAuth(authOptions)

export { handler as GET, handler as POST }
