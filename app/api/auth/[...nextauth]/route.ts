import { prismaClient } from "@/src/lib";
import NextAuth, { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { rateLimit, RateLimitConfig } from "@/src/lib/api/rateLimit";
import { LOGIN_RATE_LIMITED_MESSAGE } from "@/src/constants/auth";

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    }),
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        // Per-account limit stops password guessing; lowercased so changing
        // the email's case doesn't get a fresh bucket.
        if (rateLimit(null, { ...RateLimitConfig.AUTH, identifier: `login:${credentials.email.toLowerCase()}` })) {
          throw new Error(LOGIN_RATE_LIMITED_MESSAGE);
        }

        const user = await prismaClient.user.findUnique({
          where: { email: credentials.email },
        });

        if (!user || !user.password) {
          return null;
        }

        const isPasswordValid = await bcrypt.compare(
          credentials.password,
          user.password
        );

        if (!isPasswordValid) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
        };
      },
    }),
  ],
  session: {
    strategy: 'jwt', // Use JWT strategy for better compatibility
  },
  secret: process.env.NEXTAUTH_SECRET, // Ensure secret is set
  cookies: {
    sessionToken: {
      name: process.env.NODE_ENV === 'production' 
        ? '__Secure-next-auth.session-token'
        : 'next-auth.session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!user.email) return false;
      
      // Skip database update for credentials provider (already handled in authorize)
      if (account?.provider === 'credentials') {
        return true;
      }
      
      try {
        const existingUser = await prismaClient.user.findUnique({
          where: { email: user.email },
        });

        // An existing account registered with a different provider (e.g. a
        // password account) must not be silently taken over by an OAuth
        // sign-in for the same email.
        if (existingUser && existingUser.provider !== "Google") {
          return false;
        }

        const googleImage =
          (typeof user.image === 'string' && user.image) ||
          (profile && typeof (profile as any).picture === 'string' ? (profile as any).picture : null);

        await prismaClient.user.upsert({
          where: { email: user.email },
          update: {
            ...(googleImage ? { image: googleImage } : {}),
          },
          create: {
            id: user.id ?? crypto.randomUUID(),
            email: user.email,
            provider: "Google",
            ...(googleImage ? { image: googleImage } : {}),
          },
        });
      } catch (error) {
        console.error("Error creating/updating user:", error);
        return false;
      }
      return true;
    },
    async session({ session, token }) {
      // Ensure session has user email and image
      if (session.user) {
        if (token.email) session.user.email = token.email as string;
        if (token.picture) (session.user as any).image = token.picture as string;
      }
      return session;
    },
    async jwt({ token, user, profile }) {
      if (user) {
        token.email = user.email;
        if ((user as any).image) token.picture = (user as any).image;
      }
      if (profile && typeof (profile as any).picture === 'string') {
        token.picture = (profile as any).picture;
      }
      return token;
    },
  },
};

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };